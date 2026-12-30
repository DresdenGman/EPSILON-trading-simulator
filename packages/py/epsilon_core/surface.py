"""Two-dimensional survival surface (spec/EPSILON_STAR.md)."""

from __future__ import annotations

from .canonical import js_to_fixed
from .dates import shift_days
from .engine import run_engine
from .verdict import passes_rule

SURFACE_AXES = ("fee", "slippage", "lag", "window")

DEFAULT_SURFACE = {
    "x": {"axis": "fee", "values": [1, 2, 3, 5, 8, 13, 21, 34]},
    "y": {"axis": "lag", "values": [0, 1, 2, 3, 4, 5]},
}


def _apply_axis(config: dict, base: dict, axis: str, value: float) -> None:
    if axis in ("fee", "slippage"):
        config[axis] = base[axis] * value
    elif axis == "lag":
        config["lag"] = (base.get("lag") or 0) + value
    else:
        config["start"] = shift_days(base["start"], value)
        config["end"] = shift_days(base["end"], value)


def _raw_metric(metrics: dict, metric: str) -> float:
    if metric == "max_drawdown":
        return metrics["maxDrawdown"] * 100
    if metric == "sharpe":
        return metrics["sharpe"]
    return metrics["totalReturn"] * 100


def survival_surface(base: dict, series: dict, rule: dict, strategy: dict | None = None, axes: dict | None = None) -> dict:
    """Evaluate the rule on unrounded engine metrics, with one row per y value."""
    if axes is None:
        axes = DEFAULT_SURFACE
    x, y = axes["x"], axes["y"]
    for axis in (x["axis"], y["axis"]):
        if axis not in SURFACE_AXES:
            raise ValueError(f'Unknown surface axis "{axis}". Valid axes: {", ".join(SURFACE_AXES)}.')
    if x["axis"] == y["axis"]:
        raise ValueError("Surface axes must differ.")
    if len(x["values"]) * len(y["values"]) > 400:
        raise ValueError("Surface is limited to 400 cells.")

    cells = []
    passing = evaluated = 0
    for y_value in y["values"]:
        row = []
        for x_value in x["values"]:
            config = base.copy()
            _apply_axis(config, base, x["axis"], x_value)
            _apply_axis(config, base, y["axis"], y_value)
            try:
                output = run_engine(config, series, strategy)
                value = _raw_metric(output["metrics"], rule["metric"])
                passed = passes_rule(value, rule)
            except Exception:  # A failed probe leaves only this cell unevaluated.
                row.append({"metric": None, "pass": None})
                continue
            evaluated += 1
            passing += passed
            row.append({"metric": js_to_fixed(value, 4), "pass": passed})
        cells.append(row)

    rate = js_to_fixed(passing / evaluated, 4) if evaluated else 0
    return {"x": x, "y": y, "cells": cells, "survivalRate": rate, "evaluated": evaluated}
