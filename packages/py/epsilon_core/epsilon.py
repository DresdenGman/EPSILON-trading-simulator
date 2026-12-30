"""Breaking-distance ε* search across all five assumption axes (spec/EPSILON_STAR.md)."""

from __future__ import annotations

import math
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from .canonical import js_to_fixed
from .dates import shift_days
from .engine import run_engine
from .verdict import passes_rule

AXES: tuple[str, ...] = ("fee", "slippage", "lag", "window", "drop-asset")

FEE_GRID: list[float] = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64]
LAG_GRID: list[int] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
WINDOW_STEPS: list[int] = [5, 10, 15, 20, 30, 45, 60, 90, 120]

_UNIT_OF: dict[str, str] = {
    "fee": "× baseline",
    "slippage": "× baseline",
    "lag": "bars of extra signal delay",
    "window": "calendar days of window shift",
    "drop-asset": "assets removed",
}


def _js_to_precision(value: float, sig_figs: int) -> float:
    """Number((value).toPrecision(sig_figs)) in ECMAScript: half away from zero on exact binary value."""
    if not math.isfinite(value):
        return value
    if value == 0:
        return 0.0
    dec = Decimal(value)
    exp = dec.adjusted() - sig_figs + 1
    rounded = dec.quantize(Decimal(1).scaleb(exp), rounding=ROUND_HALF_UP)
    result = float(rounded)
    return 0.0 if result == 0 else result


def _raw_metric(metric: str, metrics: dict[str, float]) -> float:
    if metric == "max_drawdown":
        return metrics["maxDrawdown"] * 100
    if metric == "sharpe":
        return metrics["sharpe"]
    return metrics["totalReturn"] * 100


class _Probe:
    def __init__(self, series: dict[str, list[dict]], rule: dict, strategy: dict | None = None) -> None:
        self.series = series
        self.rule = rule
        self.strategy = strategy
        self.evaluations = 0

    def check(self, config: dict[str, Any]) -> dict[str, Any]:
        self.evaluations += 1
        try:
            output = run_engine(config, self.series, self.strategy)
            metrics = output["metrics"]
            value = _raw_metric(self.rule["metric"], metrics)
            return {"value": 0, "metric": value, "pass": passes_rule(value, self.rule)}
        except Exception as error:  # noqa: BLE001 — failed probe runs map to pass=None
            return {"value": 0, "metric": None, "pass": None, "error": str(error) or "failed"}


def make_probe(series: dict[str, list[dict]], rule: dict, strategy: dict | None = None) -> _Probe:
    return _Probe(series, rule, strategy)


def _transitions_of(samples: list[dict[str, Any]]) -> int:
    passes = [sample["pass"] for sample in samples if sample["pass"] is not None]
    count = 0
    for index in range(1, len(passes)):
        if passes[index] != passes[index - 1]:
            count += 1
    return count


def _axis_result(
    axis: str,
    unit: str,
    status: str,
    *,
    epsilon_star: float | int | None = None,
    detail: str | None = None,
    bracket: list[float] | list[int] | None = None,
    non_monotonic: bool = False,
    transitions: int = 0,
    fragility: float | int = 0,
    scanned: list[dict[str, Any]] | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    result: dict[str, Any] = {
        "axis": axis,
        "unit": unit,
        "status": status,
        "epsilonStar": epsilon_star,
        "detail": detail,
        "bracket": bracket,
        "nonMonotonic": non_monotonic,
        "transitions": transitions,
        "fragility": fragility,
        "scanned": scanned if scanned is not None else [],
    }
    if note is not None:
        result["note"] = note
    return result


def _scan_continuous(probe: _Probe, axis: str, base: dict[str, Any]) -> dict[str, Any]:
    base_value = base[axis]
    unit = _UNIT_OF[axis]
    if not (base_value > 0):
        return _axis_result(
            axis,
            unit,
            "not-applicable",
            note=(
                f"Baseline {axis} is 0, so multiplying it cannot change the result. "
                f"Set a non-zero {axis} to measure this axis."
            ),
        )

    def at(multiplier: float) -> dict[str, Any]:
        return {**probe.check({**base, axis: base_value * multiplier}), "value": multiplier}

    scanned = [at(multiplier) for multiplier in FEE_GRID]
    if scanned[0]["pass"] is False:
        return _axis_result(
            axis,
            unit,
            "baseline-fails",
            epsilon_star=0,
            transitions=_transitions_of(scanned),
            fragility=1,
            scanned=scanned,
        )
    if scanned[0]["pass"] is None:
        return _axis_result(
            axis,
            unit,
            "error",
            scanned=scanned,
            note=scanned[0].get("error"),
        )

    first_fail = next((i for i, sample in enumerate(scanned) if sample["pass"] is False), -1)
    transitions = _transitions_of(scanned)
    if first_fail < 0:
        return _axis_result(
            axis,
            unit,
            "unbreakable",
            detail=f"holds up to ×{FEE_GRID[-1]}",
            non_monotonic=transitions > 1,
            transitions=transitions,
            scanned=scanned,
        )

    low = float(FEE_GRID[first_fail - 1])
    high = float(FEE_GRID[first_fail])
    for _ in range(14):
        mid = math.sqrt(low * high)
        sample = at(mid)
        if sample["pass"]:
            low = mid
        else:
            high = mid

    epsilon_star = _js_to_precision(high, 4)
    fragility = js_to_fixed(max(0.0, 1 - math.log(epsilon_star) / math.log(FEE_GRID[-1])), 3)
    return _axis_result(
        axis,
        unit,
        "breaks",
        epsilon_star=epsilon_star,
        bracket=[_js_to_precision(low, 6), _js_to_precision(high, 6)],
        non_monotonic=transitions > 1,
        transitions=transitions,
        fragility=fragility,
        scanned=scanned,
    )


def _scan_lag(probe: _Probe, base: dict[str, Any]) -> dict[str, Any]:
    base_lag = base.get("lag") or 0
    unit = _UNIT_OF["lag"]
    scanned = [{**probe.check({**base, "lag": base_lag + extra}), "value": extra} for extra in LAG_GRID]
    if scanned[0]["pass"] is False:
        return _axis_result(
            "lag",
            unit,
            "baseline-fails",
            epsilon_star=0,
            transitions=_transitions_of(scanned),
            fragility=1,
            scanned=scanned,
        )
    if scanned[0]["pass"] is None:
        return _axis_result(
            "lag",
            unit,
            "error",
            scanned=scanned,
            note=scanned[0].get("error"),
        )

    usable: list[dict[str, Any]] = []
    for sample in scanned:
        if sample["pass"] is None:
            break
        usable.append(sample)

    limited = len(usable) < len(scanned)
    last_reached = int(usable[-1]["value"])
    note = (
        f"Some lagged runs could not run (lag cap reached); the scan stopped at +{last_reached} bars."
        if limited
        else None
    )
    first_fail = next((i for i, sample in enumerate(usable) if sample["pass"] is False), -1)
    transitions = _transitions_of(usable)
    if first_fail < 0:
        return _axis_result(
            "lag",
            unit,
            "unbreakable",
            detail=f"holds up to +{last_reached} bars",
            non_monotonic=transitions > 1,
            transitions=transitions,
            scanned=scanned,
            note=note,
        )

    epsilon_star = int(usable[first_fail]["value"])
    return _axis_result(
        "lag",
        unit,
        "breaks",
        epsilon_star=epsilon_star,
        bracket=[int(usable[first_fail - 1]["value"]), epsilon_star],
        non_monotonic=transitions > 1,
        transitions=transitions,
        fragility=js_to_fixed(max(0.0, 1 - epsilon_star / 10), 3),
        scanned=scanned,
        note=note,
    )


def _scan_window_direction(probe: _Probe, base: dict[str, Any], sign: int) -> dict[str, Any]:
    def at(days: int) -> dict[str, Any]:
        return {
            **probe.check(
                {
                    **base,
                    "start": shift_days(base["start"], sign * days),
                    "end": shift_days(base["end"], sign * days),
                }
            ),
            "value": sign * days,
        }

    scanned = [at(days) for days in WINDOW_STEPS]
    usable: list[dict[str, Any]] = []
    for sample in scanned:
        if sample["pass"] is None:
            break
        usable.append(sample)

    first_fail = next((i for i, sample in enumerate(usable) if sample["pass"] is False), -1)
    transitions = _transitions_of(usable)
    limited = len(usable) < len(scanned)
    if first_fail < 0:
        return {
            "scanned": scanned,
            "break_at": None,
            "bracket": None,
            "transitions": transitions,
            "limited": limited,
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
        "scanned": scanned,
        "break_at": high,
        "bracket": [sign * low, sign * high],
        "transitions": transitions,
        "limited": limited,
    }


def _scan_window(probe: _Probe, base: dict[str, Any], baseline_pass: bool) -> dict[str, Any]:
    unit = _UNIT_OF["window"]
    if not baseline_pass:
        return _axis_result("window", unit, "baseline-fails", epsilon_star=0, fragility=1)

    forward = _scan_window_direction(probe, base, 1)
    backward = _scan_window_direction(probe, base, -1)
    scanned = [
        *reversed(backward["scanned"]),
        {"value": 0, "metric": probe.check(base)["metric"], "pass": True},
        *forward["scanned"],
    ]
    transitions = max(forward["transitions"], backward["transitions"])
    candidates: list[dict[str, Any]] = []
    if forward["break_at"] is not None:
        candidates.append({"days": forward["break_at"], "direction": "forward", "bracket": forward["bracket"]})
    if backward["break_at"] is not None:
        candidates.append({"days": backward["break_at"], "direction": "backward", "bracket": backward["bracket"]})

    note = (
        "Some shifted windows lacked enough data; the scan stopped at the data boundary."
        if forward["limited"] or backward["limited"]
        else None
    )
    if not candidates:
        return _axis_result(
            "window",
            unit,
            "unbreakable",
            detail=f"holds within ±{WINDOW_STEPS[-1]} days",
            non_monotonic=transitions > 1,
            transitions=transitions,
            scanned=scanned,
            note=note,
        )

    nearest = min(candidates, key=lambda item: item["days"])
    return _axis_result(
        "window",
        unit,
        "breaks",
        epsilon_star=nearest["days"],
        detail=nearest["direction"],
        bracket=nearest["bracket"],
        non_monotonic=transitions > 1,
        transitions=transitions,
        fragility=js_to_fixed(max(0.0, 1 - nearest["days"] / WINDOW_STEPS[-1]), 3),
        scanned=scanned,
        note=note,
    )


def _scan_drop(probe: _Probe, base: dict[str, Any], baseline_pass: bool) -> dict[str, Any]:
    unit = _UNIT_OF["drop-asset"]
    universe = base["universe"]
    if len(universe) < 2:
        return _axis_result(
            "drop-asset",
            unit,
            "not-applicable",
            note="A one-asset universe has nothing to remove.",
        )
    if not baseline_pass:
        return _axis_result("drop-asset", unit, "baseline-fails", epsilon_star=0, fragility=1)

    scanned = [
        {**probe.check({**base, "universe": [item for item in universe if item != symbol]}), "value": symbol}
        for symbol in universe
    ]
    breakers = [str(sample["value"]) for sample in scanned if sample["pass"] is False]
    if not breakers:
        return _axis_result(
            "drop-asset",
            unit,
            "unbreakable",
            detail="no single removal breaks it",
            scanned=scanned,
        )

    return _axis_result(
        "drop-asset",
        unit,
        "breaks",
        epsilon_star=1,
        detail=",".join(breakers),
        fragility=js_to_fixed(0.5 + 0.5 * len(breakers) / len(universe), 3),
        scanned=scanned,
    )


def epsilon_profile(
    base: dict[str, Any],
    series: dict[str, list[dict]],
    rule: dict[str, Any],
    strategy: dict | None = None,
    axes: tuple[str, ...] | list[str] = AXES,
) -> dict[str, Any]:
    """Compute the breaking-distance ε* profile across the requested axes."""
    for axis in axes:
        if axis not in AXES:
            raise ValueError(f'Unknown epsilon axis "{axis}". Valid axes: {", ".join(AXES)}.')
    probe = make_probe(series, rule, strategy)
    baseline = probe.check(base)
    baseline_pass = baseline["pass"] is True
    profiles: list[dict[str, Any]] = []

    if baseline["pass"] is None:
        note = f"Baseline run failed: {baseline.get('error', 'unknown error')}"
        for axis in axes:
            profiles.append(_axis_result(axis, _UNIT_OF[axis], "error", note=note))
        return {
            "rule": rule,
            "baselineMetric": None,
            "baselinePasses": None,
            "axes": profiles,
            "weakest": None,
            "evaluations": probe.evaluations,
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
        (profile for profile in profiles if profile["status"] in ("breaks", "baseline-fails")),
        key=lambda profile: -profile["fragility"],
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


def describe_axis(profile: dict[str, Any]) -> str:
    """Format one axis profile as a human-readable summary string."""
    name = {
        "fee": "fee",
        "slippage": "slippage",
        "lag": "signal lag",
        "window": "window shift",
        "drop-asset": "asset removal",
    }[profile["axis"]]
    status = profile["status"]
    if status == "baseline-fails":
        return f"ε*({name}) = 0 — the baseline already fails the rule"
    if status == "unbreakable":
        suffix = " (non-monotonic)" if profile.get("nonMonotonic") else ""
        return f"ε*({name}) not reached — {profile['detail']}{suffix}"
    if status == "not-applicable":
        return f"ε*({name}) not applicable — {profile.get('note') or ''}"
    if status == "error":
        return f"ε*({name}) could not be computed — {profile.get('note') or ''}"
    axis = profile["axis"]
    if axis in ("fee", "slippage"):
        value = f"{profile['epsilonStar']}×"
    elif axis == "lag":
        value = f"{profile['epsilonStar']} bar{'' if profile['epsilonStar'] == 1 else 's'}"
    elif axis == "window":
        value = f"{profile['epsilonStar']} days {profile['detail']}"
    else:
        value = f"drop {profile['detail']}"
    suffix = " ⚠ non-monotonic" if profile.get("nonMonotonic") else ""
    return f"ε*({name}) = {value}{suffix}"
