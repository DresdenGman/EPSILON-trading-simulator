"""Weight engine (spec/ENGINE.md)."""

from __future__ import annotations

import math
from typing import Any

from .canonical import js_to_fixed
from .dsl import compile_strategy, decide
from .stdlib import find_strategy

MIN_OBSERVATIONS = 20


class EngineError(ValueError):
    pass


def _sum(values) -> float:
    # Left-to-right naive summation, as the reference engine does (Python's
    # built-in sum() uses compensated summation since 3.12).
    total = 0.0
    for value in values:
        total += value
    return total


def compute_metrics(returns: list[float], path: list[float]) -> dict[str, float]:
    n = len(returns)
    total_return = path[-1] / path[0] - 1
    mean = _sum(returns) / n
    variance = _sum((value - mean) ** 2 for value in returns) / max(n - 1, 1)
    std = math.sqrt(variance)
    annualized_vol = math.sqrt(252 * variance)
    sharpe = (math.sqrt(252) * mean) / std if annualized_vol > 0 else 0.0
    peak = path[0]
    max_drawdown = 0.0
    for value in path:
        peak = max(peak, value)
        max_drawdown = min(max_drawdown, value / peak - 1)
    m2 = _sum((value - mean) ** 2 for value in returns) / n
    m3 = _sum((value - mean) ** 3 for value in returns) / n
    m4 = _sum((value - mean) ** 4 for value in returns) / n
    return {
        "totalReturn": total_return, "sharpe": sharpe, "maxDrawdown": max_drawdown, "annualizedVol": annualized_vol,
        "meanReturn": mean, "stdReturn": std,
        "skew": m3 / m2 ** 1.5 if m2 > 0 else 0.0, "kurtosis": m4 / m2 ** 2 if m2 > 0 else 3.0,
    }


def _arrays(bars: list[dict]) -> dict[str, list[float]]:
    return {name: [bar[name] for bar in bars] for name in ("open", "high", "low", "close", "volume")}


def run_engine(config: dict[str, Any], series: dict[str, list[dict]], strategy_spec: dict | None = None) -> dict[str, Any]:
    spec = strategy_spec or find_strategy(config["strategy"])
    strategy = compile_strategy(spec, config.get("params") or {})
    universe = config["universe"]
    if not universe:
        raise EngineError("The universe is empty.")
    for symbol in universe:
        if not series.get(symbol):
            raise EngineError(f"No bars for {symbol}.")
    lag = config.get("lag", 0) or 0
    if not float(lag).is_integer() or not 0 <= lag <= 20:
        raise EngineError("lag must be an integer from 0 to 20.")
    lag = int(lag)
    min_fee = config.get("minFee", 0) or 0
    capital = config.get("capital", 100_000)
    if min_fee > 0 and not capital > 0:
        raise EngineError("minFee requires positive capital.")
    traded = {universe[0]} if strategy.assets == "first" else set(universe)
    counts: dict[str, int] = {}
    for symbol in universe:
        for bar in series[symbol]:
            counts[bar["date"]] = counts.get(bar["date"], 0) + 1
    dates = sorted(date for date, count in counts.items() if count == len(universe) and config["start"] <= date <= config["end"])
    indexes = {symbol: {bar["date"]: index for index, bar in enumerate(series[symbol])} for symbol in universe}
    arrays = {symbol: _arrays(series[symbol]) for symbol in universe}
    previous: dict[str, float] = {}
    long_state: dict[str, bool] = {}
    ledger: list[dict] = []
    path = [100.0]
    trades = 0
    for date in dates:
        gross = net = turnover = execution_cost = 0.0
        active = 0
        complete = True
        equity = path[-1] / 100 * capital
        for symbol in universe:
            index = indexes[symbol].get(date)
            if index is None or index < 1:
                complete = False
                break
            closes = arrays[symbol]["close"]
            exposure = 0.0
            if symbol in traded:
                exposure, long_state[symbol] = decide(strategy, arrays[symbol], index, lag, long_state.get(symbol, False))
            market_return = closes[index] / closes[index - 1] - 1
            symbol_turnover = abs(exposure - previous.get(symbol, 0.0))
            if min_fee > 0 and symbol_turnover > 0:
                allocation = equity / len(universe)
                notional = symbol_turnover * allocation
                fee_cash = max(config["fee"] * notional, min_fee)
                symbol_cost = fee_cash / allocation + symbol_turnover * (config["slippage"] / max(closes[index - 1], 0.01))
            else:
                symbol_cost = symbol_turnover * (config["fee"] + config["slippage"] / max(closes[index - 1], 0.01))
            if symbol_turnover > 0:
                trades += 1
            symbol_gross = exposure * market_return
            gross += symbol_gross
            net += symbol_gross - symbol_cost
            turnover += symbol_turnover
            execution_cost += symbol_cost
            active += 1 if exposure > 0 else 0
            previous[symbol] = exposure
        if not complete:
            continue
        divisor = len(universe)
        net_return = net / divisor
        ledger.append({"date": date, "grossReturn": gross / divisor, "netReturn": net_return, "turnover": turnover / divisor, "executionCost": execution_cost / divisor, "activePositions": active})
        path.append(path[-1] * (1 + net_return))
    if len(ledger) < MIN_OBSERVATIONS:
        raise EngineError(f"At least {MIN_OBSERVATIONS} aligned market observations are required; found {len(ledger)}.")
    return {
        "metrics": compute_metrics([entry["netReturn"] for entry in ledger], path),
        "ledger": ledger, "path": path, "observations": len(ledger),
        "turnover": _sum(entry["turnover"] for entry in ledger),
        "cost": _sum(entry["executionCost"] for entry in ledger),
        "trades": trades,
    }


def js_round(value: float) -> int:
    return math.floor(value + 0.5)


def sample_path(path: list[float], points: int = 32) -> list[float]:
    return [path[min(len(path) - 1, js_round(index * (len(path) - 1) / (points - 1)))] for index in range(points)]


def to_run_result(output: dict, meta: dict) -> dict:
    metrics = output["metrics"]
    return {
        **meta,
        "returnPct": js_to_fixed(metrics["totalReturn"] * 100, 2),
        "sharpe": js_to_fixed(metrics["sharpe"], 3),
        "drawdown": js_to_fixed(metrics["maxDrawdown"] * 100, 2),
        "annualizedVol": js_to_fixed(metrics["annualizedVol"] * 100, 2),
        "observations": output["observations"],
        "turnover": js_to_fixed(output["turnover"], 3),
        "costPct": js_to_fixed(output["cost"] * 100, 3),
        "trades": output["trades"],
        "path": [js_to_fixed(value, 4) for value in sample_path(output["path"])],
        "status": "succeeded",
    }


def failed_run(meta: dict, error: Exception) -> dict:
    return {**meta, "returnPct": 0, "sharpe": 0, "drawdown": 0, "annualizedVol": 0, "observations": 0, "turnover": 0, "costPct": 0, "trades": 0, "path": [], "status": "failed", "error": str(error)[:200]}
