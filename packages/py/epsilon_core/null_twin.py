"""Null twin and its random generator (spec/STATISTICS.md)."""

from __future__ import annotations

import math
from typing import Callable

from .canonical import digest, js_to_fixed
from .engine import run_engine
from .verdict import passes_rule

METHODS = ("block-bootstrap", "sign-flip")
_MASK = 0xFFFFFFFF


def seed_from_string(value: str) -> int:
    """Hash the UTF-16 code units of a seed to an unsigned 32-bit state (FNV-1a constants)."""
    encoded = value.encode("utf-16-le", "surrogatepass")
    result = 2166136261
    for index in range(0, len(encoded), 2):
        unit = encoded[index] | encoded[index + 1] << 8
        result = ((result ^ unit) * 16777619) & _MASK
    return result


def mulberry32(seed: int) -> Callable[[], float]:
    """Return a generator of uniform floats in [0, 1) with 32 bits of precision."""
    state = seed & _MASK

    def random() -> float:
        nonlocal state
        state = (state + 0x6D2B79F5) & _MASK
        mixed = ((state ^ state >> 15) * (state | 1)) & _MASK
        mixed ^= (mixed + (mixed ^ mixed >> 7) * (mixed | 61)) & _MASK
        return (mixed ^ mixed >> 14) / 4294967296

    return random


def _surrogate_bars(bars: list[dict], method: str, block_size: int, random: Callable[[], float]) -> list[dict]:
    if len(bars) < 3:
        return bars
    returns = [math.log(bar["close"] / before["close"]) for before, bar in zip(bars, bars[1:])]
    count = len(returns)
    # Left-to-right summation; built-in sum() is compensated since Python 3.12.
    total = 0.0
    for value in returns:
        total += value
    mean = total / count
    if method == "sign-flip":
        steps = [(value - mean) * (-1 if random() < 0.5 else 1) for value in returns]
    else:
        steps = []
        position = math.floor(random() * count)
        while len(steps) < count:
            steps.append(returns[position] - mean)
            # Both draws follow every return, including the last one.
            if random() < 1 / block_size:
                position = math.floor(random() * count)
            else:
                position = (position + 1) % count
    closes = [bars[0]["close"]]
    for step in steps:
        closes.append(closes[-1] * math.exp(step))
    return [{**bar, "open": close, "high": close, "low": close, "close": close} for bar, close in zip(bars, closes)]


def _raw_metric(metrics: dict, metric: str) -> float:
    if metric == "max_drawdown":
        return metrics["maxDrawdown"] * 100
    if metric == "sharpe":
        return metrics["sharpe"]
    return metrics["totalReturn"] * 100


def null_twin(config: dict, series: dict, rule: dict, strategy: dict | None = None, *, samples: int = 200,
              method: str = "block-bootstrap", block_size: int = 5, seed: str | None = None) -> dict:
    """Run the strategy on surrogate markets without directional structure and compare it with the observed run."""
    if method not in METHODS:
        raise ValueError(f"Unknown null method: {method}")
    if isinstance(samples, bool) or not isinstance(samples, int):
        raise ValueError(f"Invalid null-twin samples {samples!r}: expected an integer.")
    if isinstance(block_size, bool) or not isinstance(block_size, int):
        raise ValueError(f"Invalid null-twin block_size {block_size!r}: expected an integer.")
    samples = min(max(samples, 10), 2000)
    block_size = min(max(block_size, 1), 60)
    if seed is None:
        seed = digest({"config": config, "method": method, "blockSize": block_size})[:16]

    def value(data: dict) -> float:
        return _raw_metric(run_engine(config, data, strategy)["metrics"], rule["metric"])

    observed = value(series)
    random = mulberry32(seed_from_string(seed))
    null_values = []
    failed = 0
    for _ in range(samples):
        surrogate = {symbol: _surrogate_bars(series.get(symbol) or [], method, block_size, random)
                     for symbol in config["universe"]}
        try:
            null_values.append(value(surrogate))
        except Exception:  # A failed surrogate run is counted and left out of the null distribution.
            failed += 1
    # Compare and apply the rule before rounding.
    higher = rule["operator"] in ("gt", "gte")
    as_good = sum(item >= observed if higher else item <= observed for item in null_values)
    passing = sum(passes_rule(item, rule) for item in null_values)
    return {
        "method": method,
        "samples": samples,
        "blockSize": block_size,
        "seed": seed,
        "observed": observed,
        "nullValues": [js_to_fixed(item, 4) for item in null_values],
        "pValue": js_to_fixed((1 + as_good) / (len(null_values) + 1), 4),
        "nullPassRate": js_to_fixed(passing / len(null_values), 4) if null_values else 0,
        "failedSamples": failed,
    }
