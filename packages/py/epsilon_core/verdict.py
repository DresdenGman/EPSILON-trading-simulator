"""Verdicts (spec/EVIDENCE_V3.md §Verdict)."""

from __future__ import annotations

from .canonical import js_to_fixed


def passes_rule(value: float, rule: dict) -> bool:
    operator, threshold = rule["operator"], rule["threshold"]
    if operator == "gt":
        return value > threshold
    if operator == "gte":
        return value >= threshold
    if operator == "lt":
        return value < threshold
    return value <= threshold


def metric_value(run: dict, metric: str) -> float:
    return run["drawdown"] if metric == "max_drawdown" else run["sharpe"] if metric == "sharpe" else run["returnPct"]


def margin(value: float, rule: dict) -> float:
    return value - rule["threshold"] if rule["operator"] in ("gt", "gte") else rule["threshold"] - value


def evaluate_verdict(runs: list[dict], rule: dict) -> dict:
    if len(runs) < 2:
        raise ValueError("Evidence requires one baseline and at least one perturbation.")
    baseline, tested = runs[0], runs[1:]
    reasons = []
    succeeded = [run for run in tested if run["status"] == "succeeded"]
    failed = [run for run in tested if run["status"] != "succeeded"]
    if baseline["status"] != "succeeded":
        reasons.append(f"Baseline could not be computed: {baseline.get('error', 'unknown error')}.")
    elif baseline["trades"] == 0:
        reasons.append("The baseline made no trades, so the claim was never exercised.")
    if failed:
        reasons.append(f"{len(failed)} perturbation{'' if len(failed) == 1 else 's'} could not be computed ({', '.join(run['label'] for run in failed)}); stability is incomplete.")
    values = [(run, metric_value(run, rule["metric"])) for run in succeeded]
    passed = [item for item in values if passes_rule(item[1], rule)]
    failures = sorted((item for item in values if not passes_rule(item[1], rule)), key=lambda item: abs(margin(item[1], rule)))
    base_value = metric_value(baseline, rule["metric"]) if baseline["status"] == "succeeded" else None
    sensitivities = [] if base_value is None else sorted(
        ({"runId": run["id"], "label": run["label"], "delta": js_to_fixed(metric_value(run, rule["metric"]) - base_value, 3)} for run in succeeded),
        key=lambda item: -abs(item["delta"]),
    )
    all_values = ([] if base_value is None else [base_value]) + [value for _, value in values]
    higher = rule["operator"] in ("gt", "gte")
    if reasons:
        verdict = "inconclusive"
    else:
        scope = len(passed) == len(tested) if rule["perturbationScope"] == "all" else len(passed) > 0
        verdict = "survives" if scope else "fragile" if passed else "rejected"
    return {
        "survivalCount": len(passed), "testedCount": len(tested), "failedCount": len(failed),
        "worstCase": (min(all_values) if higher else max(all_values)) if all_values else None,
        "worstMargin": js_to_fixed(min(margin(value, rule) for _, value in values), 3) if values else None,
        "largestSensitivity": sensitivities[0] if sensitivities else None,
        "nearestFailure": {"runId": failures[0][0]["id"], "label": failures[0][0]["label"], "value": failures[0][1]} if failures else None,
        "verdict": verdict, "reasons": reasons,
    }
