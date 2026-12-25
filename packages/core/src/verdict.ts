import type { FalsificationRule, Metric, Operator, RunResult } from "./types.ts";

export type Verdict = "survives" | "fragile" | "rejected" | "inconclusive";

export type EvidenceVerdict = {
  survivalCount: number;
  testedCount: number;
  failedCount: number;
  worstCase: number | null;
  worstMargin: number | null;
  largestSensitivity: { runId: string; label: string; delta: number } | null;
  nearestFailure: { runId: string; label: string; value: number } | null;
  verdict: Verdict;
  reasons: string[];
};

const METRICS: Metric[] = ["net_return", "max_drawdown", "sharpe"];
const OPERATORS: Operator[] = ["gt", "gte", "lt", "lte"];

export function isRule(value: unknown): value is FalsificationRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as Record<string, unknown>;
  return METRICS.includes(rule.metric as Metric)
    && OPERATORS.includes(rule.operator as Operator)
    && typeof rule.threshold === "number" && Number.isFinite(rule.threshold) && Math.abs(rule.threshold) <= 1_000
    && (rule.perturbationScope === "all" || rule.perturbationScope === "any");
}

/**
 * Return an explanation when a max_drawdown rule can never pass or never fail.
 * Drawdown is reported as 0% or a negative percentage (path / peak - 1), so
 * positive thresholds and the boundary rules <= 0 / > 0 are constant.
 */
export function ruleIssue(rule: FalsificationRule): string | null {
  if (rule.metric !== "max_drawdown") return null;
  const { operator, threshold } = rule;
  if (operator === "lt" && threshold > 0) {
    return `Maximum drawdown is reported as 0% or a negative percentage (for example, -${threshold}% for a ${threshold}% drop), so maximum drawdown < ${threshold}% always passes. Use maximum drawdown > -${threshold}% (operator "gt", threshold -${threshold}).`;
  }
  if (operator === "lte" && threshold >= 0) {
    return threshold > 0
      ? `Maximum drawdown is reported as 0% or a negative percentage (for example, -${threshold}% for a ${threshold}% drop), so maximum drawdown <= ${threshold}% always passes. Use maximum drawdown >= -${threshold}% (operator "gte", threshold -${threshold}).`
      : `Maximum drawdown is reported as 0% or a negative percentage, so maximum drawdown <= 0% always passes. Use a negative threshold such as maximum drawdown > -15% (operator "gt", threshold -15), or maximum drawdown >= 0% to require zero drawdown.`;
  }
  if (operator === "gt" && threshold >= 0) {
    return threshold > 0
      ? `Maximum drawdown is reported as 0% or a negative percentage (for example, -${threshold}% for a ${threshold}% drop), so maximum drawdown > ${threshold}% can never pass. Use maximum drawdown >= -${threshold}% (operator "gte", threshold -${threshold}) or > -${threshold}% (operator "gt", threshold -${threshold}) to cap drawdown.`
      : `Maximum drawdown is reported as 0% or a negative percentage, so maximum drawdown > 0% can never pass. Use a negative threshold such as maximum drawdown > -15% (operator "gt", threshold -15), or maximum drawdown >= 0% to require zero drawdown.`;
  }
  if (operator === "gte" && threshold > 0) {
    return `Maximum drawdown is reported as 0% or a negative percentage (for example, -${threshold}% for a ${threshold}% drop), so maximum drawdown >= ${threshold}% can never pass. Use maximum drawdown >= -${threshold}% (operator "gte", threshold -${threshold}) to cap drawdown.`;
  }
  return null;
}

export function passesRule(value: number, rule: FalsificationRule): boolean {
  if (rule.operator === "gt") return value > rule.threshold;
  if (rule.operator === "gte") return value >= rule.threshold;
  if (rule.operator === "lt") return value < rule.threshold;
  return value <= rule.threshold;
}

export function metricValue(run: Pick<RunResult, "returnPct" | "drawdown" | "sharpe">, metric: Metric): number {
  if (metric === "max_drawdown") return run.drawdown;
  if (metric === "sharpe") return run.sharpe;
  return run.returnPct;
}

export function margin(value: number, rule: FalsificationRule): number {
  return rule.operator === "gt" || rule.operator === "gte" ? value - rule.threshold : rule.threshold - value;
}

export function describeRule(rule: FalsificationRule): string {
  const metric = rule.metric === "net_return" ? "net total return" : rule.metric === "max_drawdown" ? "maximum drawdown" : "annualized Sharpe";
  const operator = { gt: ">", gte: "≥", lt: "<", lte: "≤" }[rule.operator];
  const suffix = rule.metric === "sharpe" ? "" : "%";
  return `Reject the claim unless ${metric} ${operator} ${rule.threshold}${suffix} for ${rule.perturbationScope === "all" ? "every required perturbation" : "at least one perturbation"}.`;
}

/**
 * Evaluate a baseline (runs[0]) and its perturbations. The benchmark row, if
 * any, must not be included here — it is a reference, not a test.
 *
 * Four verdicts:
 *   inconclusive — the baseline failed or made zero trades, or a required
 *                  perturbation could not be computed (stability incomplete);
 *   survives     — the rule holds under the required scope;
 *   fragile      — some but not all perturbations pass (scope "all");
 *   rejected     — no perturbation passes.
 * For complete evidence the survives / fragile / rejected outcomes are
 * identical to evidence v2's evaluateEvidence.
 */
export function evaluate(runs: RunResult[], rule: FalsificationRule): EvidenceVerdict {
  if (runs.length < 2) throw new Error("Evidence requires one baseline and at least one perturbation.");
  const [baseline, ...tested] = runs;
  const reasons: string[] = [];
  const succeeded = tested.filter((run) => run.status === "succeeded");
  const failed = tested.filter((run) => run.status !== "succeeded");
  if (baseline.status !== "succeeded") reasons.push(`Baseline could not be computed: ${baseline.error ?? "unknown error"}.`);
  else if (baseline.trades === 0) reasons.push("The baseline made no trades, so the claim was never exercised.");
  if (failed.length) reasons.push(`${failed.length} perturbation${failed.length === 1 ? "" : "s"} could not be computed (${failed.map((run) => run.label).join(", ")}); stability is incomplete.`);

  const testedValues = succeeded.map((run) => ({ run, value: metricValue(run, rule.metric) }));
  const passed = testedValues.filter(({ value }) => passesRule(value, rule));
  const failures = testedValues.filter(({ value }) => !passesRule(value, rule)).sort((a, b) => Math.abs(margin(a.value, rule)) - Math.abs(margin(b.value, rule)));
  const baseValue = baseline.status === "succeeded" ? metricValue(baseline, rule.metric) : null;
  const sensitivities = baseValue === null ? [] : succeeded
    .map((run) => ({ runId: run.id, label: run.label, delta: Number((metricValue(run, rule.metric) - baseValue).toFixed(3)) }))
    .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const allValues = [...(baseValue === null ? [] : [baseValue]), ...testedValues.map(({ value }) => value)];
  const higherIsBetter = rule.operator === "gt" || rule.operator === "gte";

  let verdict: Verdict;
  if (reasons.length) verdict = "inconclusive";
  else {
    const scopePassed = rule.perturbationScope === "all" ? passed.length === tested.length : passed.length > 0;
    verdict = scopePassed ? "survives" : passed.length > 0 ? "fragile" : "rejected";
  }
  return {
    survivalCount: passed.length,
    testedCount: tested.length,
    failedCount: failed.length,
    worstCase: allValues.length ? (higherIsBetter ? Math.min(...allValues) : Math.max(...allValues)) : null,
    worstMargin: testedValues.length ? Number(Math.min(...testedValues.map(({ value }) => margin(value, rule))).toFixed(3)) : null,
    largestSensitivity: sensitivities[0] ?? null,
    nearestFailure: failures[0] ? { runId: failures[0].run.id, label: failures[0].run.label, value: failures[0].value } : null,
    verdict,
    reasons,
  };
}
