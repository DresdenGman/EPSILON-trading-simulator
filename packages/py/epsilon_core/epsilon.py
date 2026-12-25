"""Breaking distance ε* search across assumption axes (fee, slippage, lag, window, drop-asset).

Standard library only; matches spec/EPSILON_STAR.md and packages/core/src/epsilon.ts.
"""

from __future__ import annotations

import math
from typing import Any, Callable, Sequence

from .canonical import js_to_fixed
from .dates import shift_days
from .engine import run_engine
from .verdict import passes_rule

AXES: tuple[str, ...] = ("fee", "slippage", "lag", "window", "drop-asset")
FEE_GRID: tuple[float, ...] = (1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64)
LAG_GRID: tuple[int, ...] = (0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10)
WINDOW_STEPS: tuple[int, ...] = (5, 10, 15, 20, 30, 45, 60, 90, 120)

_UNIT_OF: dict[str, str] = {
    "fee": "× baseline",
    "slippage": "× baseline",
    "lag": "bars of extra signal delay",
    "window": "calendar days of window shift",
    "drop-asset": "assets removed",
}


def _to_precision(value: float, digits: int) -> float:
    return float(f"{value:.{digits}g}")


def _to_fixed_num(value: float, digits: int) -> float:
    return float(js_to_fixed(value, digits))


def _raw_metric(metric: str, metrics: dict[str, float]) -> float:
    if metric == "max_drawdown":
        return metrics["maxDrawdown"] * 100.0
    if metric == "sharpe":
        return metrics["sharpe"]
    return metrics["totalReturn"] * 100.0


class _Probe:
    def __init__(self, series: dict[str, list[dict[str, Any]]], rule: dict[str, Any], strategy: dict[str, Any] | None = None):
        self.series = series
        self.rule = rule
        self.strategy = strategy
        self.evaluations = 0

    def check(self, config: dict[str, Any]) -> dict[str, Any]:
        self.evaluations += 1
        try:
            output = run_engine(config, self.series, self.strategy)
            value = _raw_metric(self.rule["metric"], output["metrics"])
            return {"value": 0, "metric": value, "pass": passes_rule(value, self.rule)}
        except Exception as error:
            return {"value": 0, "metric": None, "pass": None, "error": str(error) or "failed"}


def _transitions_of(samples: Sequence[dict[str, Any]]) -> int:
    passes = [sample["pass"] for sample in samples if sample["pass"] is not None]
    count = 0
    for idx in range(1, len(passes)):
        if passes[idx] != passes[idx - 1]:
            count += 1
    return count


def _scan_continuous(probe: _Probe, axis: str, base: dict[str, Any]) -> dict[str, Any]:
    base_value = float(base[axis])
    unit = _UNIT_OF[axis]
    if not (base_value > 0):
        return {
            "axis": axis, "unit": unit, "status": "not-applicable", "epsilonStar": None,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 0, "scanned": [],
            "note": f"Baseline {axis} is 0, so multiplying it cannot change the result. Set a non-zero {axis} to measure this axis.",
        }

    def at(multiplier: float) -> dict[str, Any]:
        cfg = {**base, axis: base_value * multiplier}
        sample = probe.check(cfg)
        sample["value"] = multiplier
        return sample

    scanned = [at(m) for m in FEE_GRID]
    if scanned[0]["pass"] is False:
        return {
            "axis": axis, "unit": unit, "status": "baseline-fails", "epsilonStar": 0,
            "detail": None, "bracket": None, "nonMonotonic": False,
            "transitions": _transitions_of(scanned), "fragility": 1, "scanned": scanned,
        }
    if scanned[0]["pass"] is None:
        return {
            "axis": axis, "unit": unit, "status": "error", "epsilonStar": None,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 0, "scanned": scanned, "note": scanned[0].get("error"),
        }
    first_fail = next((i for i, s in enumerate(scanned) if s["pass"] is False), -1)
    transitions = _transitions_of(scanned)
    if first_fail < 0:
        return {
            "axis": axis, "unit": unit, "status": "unbreakable", "epsilonStar": None,
            "detail": f"holds up to ×{FEE_GRID[-1]}", "bracket": None,
            "nonMonotonic": transitions > 1, "transitions": transitions,
            "fragility": 0, "scanned": scanned,
        }
    low = float(FEE_GRID[first_fail - 1])
    high = float(FEE_GRID[first_fail])
    for _ in range(14):
        mid = math.sqrt(low * high)
        sample = at(mid)
        if sample["pass"]:
            low = mid
        else:
            high = mid
    epsilon_star = _to_precision(high, 4)
    fragility = _to_fixed_num(max(0.0, 1.0 - math.log(epsilon_star) / math.log(FEE_GRID[-1])), 3)
    return {
        "axis": axis, "unit": unit, "status": "breaks", "epsilonStar": epsilon_star,
        "detail": None, "bracket": [_to_precision(low, 6), _to_precision(high, 6)],
        "nonMonotonic": transitions > 1, "transitions": transitions,
        "fragility": fragility, "scanned": scanned,
    }


def _scan_lag(probe: _Probe, base: dict[str, Any]) -> dict[str, Any]:
    base_lag = int(base.get("lag", 0) or 0)
    unit = _UNIT_OF["lag"]
    scanned = []
    for extra in LAG_GRID:
        sample = probe.check({**base, "lag": base_lag + extra})
        sample["value"] = extra
        scanned.append(sample)
    if scanned[0]["pass"] is False:
        return {
            "axis": "lag", "unit": unit, "status": "baseline-fails", "epsilonStar": 0,
            "detail": None, "bracket": None, "nonMonotonic": False,
            "transitions": _transitions_of(scanned), "fragility": 1, "scanned": scanned,
        }
    if scanned[0]["pass"] is None:
        return {
            "axis": "lag", "unit": unit, "status": "error", "epsilonStar": None,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 0, "scanned": scanned, "note": scanned[0].get("error"),
        }
    first_fail = next((i for i, s in enumerate(scanned) if s["pass"] is False), -1)
    transitions = _transitions_of(scanned)
    if first_fail < 0:
        return {
            "axis": "lag", "unit": unit, "status": "unbreakable", "epsilonStar": None,
            "detail": f"holds up to +{LAG_GRID[-1]} bars", "bracket": None,
            "nonMonotonic": transitions > 1, "transitions": transitions,
            "fragility": 0, "scanned": scanned,
        }
    epsilon_star = LAG_GRID[first_fail]
    fragility = _to_fixed_num(max(0.0, 1.0 - epsilon_star / 10.0), 3)
    return {
        "axis": "lag", "unit": unit, "status": "breaks", "epsilonStar": epsilon_star,
        "detail": None, "bracket": [LAG_GRID[first_fail - 1], epsilon_star],
        "nonMonotonic": transitions > 1, "transitions": transitions,
        "fragility": fragility, "scanned": scanned,
    }


def _scan_window_direction(probe: _Probe, base: dict[str, Any], sign: int) -> dict[str, Any]:
    def at(days: int) -> dict[str, Any]:
        sample = probe.check({
            **base,
            "start": shift_days(base["start"], sign * days),
            "end": shift_days(base["end"], sign * days),
        })
        sample["value"] = sign * days
        return sample

    scanned = [at(d) for d in WINDOW_STEPS]
    usable = []
    for sample in scanned:
        if sample["pass"] is None:
            break
        usable.append(sample)
    first_fail = next((i for i, s in enumerate(usable) if s["pass"] is False), -1)
    limited = len(usable) < len(scanned)
    if first_fail < 0:
        return {
            "scanned": scanned, "breakAt": None, "bracket": None,
            "transitions": _transitions_of(usable), "limited": limited,
        }
    low = 0 if first_fail == 0 else WINDOW_STEPS[first_fail - 1]
    high = WINDOW_STEPS[first_fail]
    while high - low > 1:
        mid = (low + high) // 2
        sample = at(mid)
        if sample["pass"] is None:
            break
        if sample["pass"]:
            low = mid
        else:
            high = mid
    return {
        "scanned": scanned, "breakAt": high, "bracket": [sign * low, sign * high],
        "transitions": _transitions_of(usable), "limited": limited,
    }


def _scan_window(probe: _Probe, base: dict[str, Any], baseline_pass: bool) -> dict[str, Any]:
    unit = _UNIT_OF["window"]
    if not baseline_pass:
        return {
            "axis": "window", "unit": unit, "status": "baseline-fails", "epsilonStar": 0,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 1, "scanned": [],
        }
    forward = _scan_window_direction(probe, base, 1)
    backward = _scan_window_direction(probe, base, -1)
    scanned = list(reversed(backward["scanned"])) + [{"value": 0, "metric": probe.check(base)["metric"], "pass": True}] + forward["scanned"]
    transitions = max(forward["transitions"], backward["transitions"])
    candidates = []
    if forward["breakAt"] is not None:
        candidates.append({"days": forward["breakAt"], "direction": "forward", "bracket": forward["bracket"]})
    if backward["breakAt"] is not None:
        candidates.append({"days": backward["breakAt"], "direction": "backward", "bracket": backward["bracket"]})
    note = "Some shifted windows lacked enough data; the scan stopped at the data boundary." if (forward["limited"] or backward["limited"]) else None
    if not candidates:
        res: dict[str, Any] = {
            "axis": "window", "unit": unit, "status": "unbreakable", "epsilonStar": None,
            "detail": f"holds within ±{WINDOW_STEPS[-1]} days", "bracket": None,
            "nonMonotonic": transitions > 1, "transitions": transitions,
            "fragility": 0, "scanned": scanned,
        }
        if note is not None:
            res["note"] = note
        return res
    candidates.sort(key=lambda c: c["days"])
    nearest = candidates[0]
    fragility = _to_fixed_num(max(0.0, 1.0 - nearest["days"] / WINDOW_STEPS[-1]), 3)
    res = {
        "axis": "window", "unit": unit, "status": "breaks", "epsilonStar": nearest["days"],
        "detail": nearest["direction"], "bracket": nearest["bracket"],
        "nonMonotonic": transitions > 1, "transitions": transitions,
        "fragility": fragility, "scanned": scanned,
    }
    if note is not None:
        res["note"] = note
    return res


def _scan_drop(probe: _Probe, base: dict[str, Any], baseline_pass: bool) -> dict[str, Any]:
    unit = _UNIT_OF["drop-asset"]
    universe = list(base["universe"])
    if len(universe) < 2:
        return {
            "axis": "drop-asset", "unit": unit, "status": "not-applicable", "epsilonStar": None,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 0, "scanned": [], "note": "A one-asset universe has nothing to remove.",
        }
    if not baseline_pass:
        return {
            "axis": "drop-asset", "unit": unit, "status": "baseline-fails", "epsilonStar": 0,
            "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
            "fragility": 1, "scanned": [],
        }
    scanned = []
    for symbol in universe:
        sample = probe.check({**base, "universe": [item for item in universe if item != symbol]})
        sample["value"] = symbol
        scanned.append(sample)
    breakers = [str(s["value"]) for s in scanned if s["pass"] is False]
    if not breakers:
        return {
            "axis": "drop-asset", "unit": unit, "status": "unbreakable", "epsilonStar": None,
            "detail": "no single removal breaks it", "bracket": None,
            "nonMonotonic": False, "transitions": 0, "fragility": 0, "scanned": scanned,
        }
    fragility = _to_fixed_num(0.5 + 0.5 * len(breakers) / len(universe), 3)
    return {
        "axis": "drop-asset", "unit": unit, "status": "breaks", "epsilonStar": 1,
        "detail": ",".join(breakers), "bracket": None,
        "nonMonotonic": False, "transitions": 0, "fragility": fragility, "scanned": scanned,
    }


def epsilon_profile(
    base: dict[str, Any],
    series: dict[str, list[dict[str, Any]]],
    rule: dict[str, Any],
    strategy: dict[str, Any] | None = None,
    axes: Sequence[str] = AXES,
) -> dict[str, Any]:
    probe = _Probe(series, rule, strategy)
    baseline = probe.check(base)
    baseline_pass = baseline["pass"] is True
    profiles: list[dict[str, Any]] = []
    if baseline["pass"] is None:
        err = baseline.get("error") or "unknown error"
        for axis in axes:
            profiles.append({
                "axis": axis, "unit": _UNIT_OF[axis], "status": "error", "epsilonStar": None,
                "detail": None, "bracket": None, "nonMonotonic": False, "transitions": 0,
                "fragility": 0, "scanned": [], "note": f"Baseline run failed: {err}",
            })
        return {
            "rule": rule, "baselineMetric": None, "baselinePasses": None,
            "axes": profiles, "weakest": None, "evaluations": probe.evaluations,
        }
    for axis in axes:
        if axis in ("fee", "slippage"):
            profiles.append(_scan_continuous(probe, axis, base))
        elif axis == "lag":
            profiles.append(_scan_lag(probe, base))
        elif axis == "window":
            profiles.append(_scan_window(probe, base, baseline_pass))
        else:
            profiles.append(_scan_drop(probe, base, baseline_pass))
    ranked = sorted(
        (p for p in profiles if p["status"] in ("breaks", "baseline-fails")),
        key=lambda p: p["fragility"],
        reverse=True,
    )
    weakest = (
        {
            "axis": ranked[0]["axis"],
            "fragility": ranked[0]["fragility"],
            "epsilonStar": ranked[0]["epsilonStar"],
            "detail": ranked[0]["detail"],
        }
        if ranked
        else None
    )
    return {
        "rule": rule,
        "baselineMetric": baseline["metric"],
        "baselinePasses": baseline["pass"],
        "axes": profiles,
        "weakest": weakest,
        "evaluations": probe.evaluations,
    }
