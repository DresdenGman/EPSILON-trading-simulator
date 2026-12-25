"""Perturbation field runner (spec/PERTURBATIONS.md §Field)."""

from __future__ import annotations

import math
import re
from datetime import datetime, timezone

from .canonical import digest
from .engine import failed_run, run_engine, to_run_result
from .perturb import apply_perturbation, category_of
from .stdlib import find_strategy
from .verdict import evaluate_verdict, metric_value


def _quantile_index(count: int, quantile: float) -> int:
    return min(count - 1, max(0, math.floor(quantile * (count - 1) + 0.5)))


def _instant(text: str) -> datetime:
    # Date.parse treats a bare year as January 1 and keeps millisecond precision.
    if re.fullmatch(r"[0-9]{4}", text):
        text += "-01-01"
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"  # Python 3.10 does not parse Z.
    elif re.search(r"[+-][0-9]{4}$", text):
        text = text[:-2] + ":" + text[-2:]
    text = re.sub(r"\.([0-9]+)", lambda m: "." + m[1][:3].ljust(3, "0"), text)
    value = datetime.fromisoformat(text)
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _registration_ok(edit: dict, run_started_at: str) -> bool:
    body = {key: value for key, value in edit.items() if key != "registrationHash"}
    return digest(body) == edit.get("registrationHash") and _instant(edit["registeredAt"]) <= _instant(run_started_at)


def run_one(config: dict, series: dict, strategy: dict, meta: dict) -> tuple[dict, dict | None]:
    try:
        output = run_engine(config, series, strategy)
        return to_run_result(output, meta), output
    except Exception as error:  # noqa: BLE001 — any engine failure is recorded, not raised
        return failed_run(meta, error), None


def run_perturbation(base: dict, series: dict, strategy: dict, perturbation: dict, rule: dict, run_started_at: str) -> dict:
    meta = {"id": perturbation["id"], "label": perturbation["label"], "changed": "", "category": category_of(perturbation)}
    try:
        for edit in perturbation["edits"]:
            if edit["category"] == "custom" and not _registration_ok(edit, run_started_at):
                raise ValueError("Unregistered custom perturbation.")
        first = apply_perturbation(base, series, perturbation, 0)
        meta["changed"] = " + ".join(first["changed"])
        if first["seeds"] == 1:
            return run_one(first["config"], first["series"], strategy, meta)[0]
        outcomes = []
        for seed in range(first["seeds"]):
            applied = first if seed == 0 else apply_perturbation(base, series, perturbation, seed)
            run, _ = run_one(applied["config"], applied["series"], strategy, meta)
            if run["status"] != "succeeded":
                return run
            outcomes.append(run)
        sign = 1 if rule["operator"] in ("gt", "gte") else -1
        ordered = sorted(outcomes, key=lambda run: sign * metric_value(run, rule["metric"]))
        quantile = first["quantile"] if first["quantile"] is not None else 0.5
        chosen = ordered[_quantile_index(len(ordered), quantile)]
        values = sorted(metric_value(run, rule["metric"]) for run in outcomes)
        return {**chosen, "distribution": {"seeds": len(outcomes), "quantile": quantile, "min": values[0], "median": values[_quantile_index(len(values), 0.5)], "max": values[-1], "metric": rule["metric"]}}
    except Exception as error:  # noqa: BLE001
        return failed_run(meta, error)


def run_field(config: dict, series: dict, perturbations: list[dict], rule: dict, strategy: dict | None = None, run_started_at: str = "9999", benchmark: bool = True) -> dict:
    spec = strategy or find_strategy(config["strategy"])
    baseline, output = run_one(config, series, spec, {"id": "baseline", "label": "Baseline", "changed": "None", "category": "baseline"})
    runs = [run_perturbation(config, series, spec, perturbation, rule, run_started_at) for perturbation in perturbations]
    bench = None
    if benchmark:
        bench = run_one({**config, "strategy": "buy-and-hold", "params": {}, "lag": 0}, series, find_strategy("buy-and-hold"), {"id": "benchmark", "label": "Benchmark · buy & hold", "changed": "Strategy → buy & hold (reference, not a test)", "category": "benchmark"})[0]
    return {"baseline": baseline, "perturbations": runs, "benchmark": bench, "verdict": evaluate_verdict([baseline, *runs], rule), "baselineOutput": output}
