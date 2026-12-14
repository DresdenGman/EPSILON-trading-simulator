import { compileStrategy, type StrategySpec } from "./dsl.ts";
import { failedRun, resolveStrategy, runEngine, toRunResult, type EngineOutput } from "./engine.ts";
import { applyPerturbation, categoryOf, verifyRegistration, type Perturbation } from "./perturb.ts";
import { evaluate, metricValue, type EvidenceVerdict } from "./verdict.ts";
import { findStrategy } from "./stdlib.ts";
import type { FalsificationRule, LedgerEntry, Metric, RunConfig, RunResult, Series } from "./types.ts";

export type FieldResult = {
  baseline: RunResult;
  baselineOutput: EngineOutput | null;
  perturbations: RunResult[];
  benchmark: RunResult | null;
  verdict: EvidenceVerdict;
  baselineLedger: LedgerEntry[];
};

function quantileIndex(count: number, quantile: number): number {
  return Math.min(count - 1, Math.max(0, Math.round(quantile * (count - 1))));
}

/** Higher-is-better orientation of the rule metric (drawdown is negative: −5 beats −20). */
export function higherIsBetter(rule: FalsificationRule): boolean {
  return rule.operator === "gt" || rule.operator === "gte";
}

export function runOne(config: RunConfig, series: Series, strategy: StrategySpec, meta: { id: string; label: string; changed: string; category: string }): { run: RunResult; output: EngineOutput | null } {
  try {
    const output = runEngine(config, series, strategy);
    return { run: toRunResult(output, meta), output };
  } catch (error) {
    return { run: failedRun(meta, error), output: null };
  }
}

export function runPerturbation(base: RunConfig, series: Series, strategy: StrategySpec, perturbation: Perturbation, rule: FalsificationRule, runStartedAt: string): RunResult {
  const meta = { id: perturbation.id, label: perturbation.label, changed: "", category: categoryOf(perturbation) };
  try {
    for (const edit of perturbation.edits) {
      if (edit.category !== "custom") continue;
      const check = verifyRegistration(edit, runStartedAt);
      if (!check.ok) throw new Error(`Unregistered custom perturbation: ${check.reason}`);
    }
    const first = applyPerturbation(base, series, perturbation, 0);
    meta.changed = first.changed.join(" + ");
    if (first.seeds === 1) return runOne(first.config, first.series, strategy, meta).run;
    const outcomes: RunResult[] = [];
    for (let seed = 0; seed < first.seeds; seed += 1) {
      const applied = seed === 0 ? first : applyPerturbation(base, series, perturbation, seed);
      const { run } = runOne(applied.config, applied.series, strategy, meta);
      if (run.status !== "succeeded") return run;
      outcomes.push(run);
    }
    const sign = higherIsBetter(rule) ? 1 : -1;
    const sorted = [...outcomes].sort((a, b) => sign * (metricValue(a, rule.metric) - metricValue(b, rule.metric)));
    const quantile = first.quantile ?? 0.5;
    const chosen = sorted[quantileIndex(sorted.length, quantile)];
    const values = outcomes.map((run) => metricValue(run, rule.metric)).sort((a, b) => a - b);
    return {
      ...chosen,
      distribution: { seeds: outcomes.length, quantile, min: values[0], median: values[quantileIndex(values.length, 0.5)], max: values[values.length - 1], metric: rule.metric as Metric },
    };
  } catch (error) {
    return failedRun(meta, error);
  }
}

export type FieldInput = {
  config: RunConfig;
  series: Series;
  strategy?: StrategySpec;
  perturbations: Perturbation[];
  rule: FalsificationRule;
  /** Include a buy-and-hold reference row on the same universe and window. */
  benchmark?: boolean;
  runStartedAt?: string;
};

export function runField(input: FieldInput): FieldResult {
  const strategy = input.strategy ?? resolveStrategy(input.config.strategy);
  compileStrategy(strategy, input.config.params ?? {}); // fail fast on invalid specs
  const startedAt = input.runStartedAt ?? new Date().toISOString();
  const { run: baseline, output } = runOne(input.config, input.series, strategy, { id: "baseline", label: "Baseline", changed: "None", category: "baseline" });
  const perturbations = input.perturbations.map((perturbation) => runPerturbation(input.config, input.series, strategy, perturbation, input.rule, startedAt));
  let benchmark: RunResult | null = null;
  if (input.benchmark !== false) {
    const buyAndHold = findStrategy("buy-and-hold") as StrategySpec;
    benchmark = runOne({ ...input.config, strategy: "buy-and-hold", params: {}, lag: 0 }, input.series, buyAndHold, { id: "benchmark", label: "Benchmark · buy & hold", changed: "Strategy → buy & hold (reference, not a test)", category: "benchmark" }).run;
  }
  return {
    baseline,
    baselineOutput: output,
    perturbations,
    benchmark,
    verdict: evaluate([baseline, ...perturbations], input.rule),
    baselineLedger: output?.ledger ?? [],
  };
}
