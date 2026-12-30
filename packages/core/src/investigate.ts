// One call from a claim to a v3 evidence artifact. Used by the lab worker, the
// command line, the GitHub Action and the conformance tests, so they all
// produce the same artifact for the same input.

import { createEvidence, rootLineage, summarizeNullTwin, type EvidenceV3, type Lineage, type SoftwareIdentity, EVIDENCE_LIMITATIONS_V3, PROTOCOL_VERSION, ENGINE_REVISION } from "./evidence.ts";
import { epsilonProfile, survivalSurface, DEFAULT_SURFACE, AXES, type AxisId, type SurfaceAxis } from "./epsilon.ts";
import { resolveStrategy, runEngine } from "./engine.ts";
import { requiredRange, standardSetV1, type Perturbation } from "./perturb.ts";
import { runField } from "./runner.ts";
import { deflatedSharpe, nullTwin, TrialLedger, validateNullTwinOptions, type NullTwinOptions } from "./stats.ts";
import { syntheticData, WARMUP_DAYS } from "./data.ts";
import { CSP_ANCHOR } from "./csp.ts";
import { toTime } from "./dates.ts";
import { compileStrategy, type StrategySpec } from "./dsl.ts";
import type { DataProvenance, FalsificationRule, RunConfig, Series } from "./types.ts";

export type InvestigationInput = {
  claim: string;
  falsification?: string;
  rule: FalsificationRule;
  config: RunConfig;
  strategy?: StrategySpec;
  /** Omit for the controlled synthetic market (CSP-v1). */
  data?: { series: Series; provenance: DataProvenance };
  perturbations?: Perturbation[];
  epsilon?: boolean | readonly AxisId[];
  surface?: boolean | { x: SurfaceAxis; y: SurfaceAxis };
  nullTwin?: false | NullTwinOptions;
  /** Trials already run in this session (for the deflated Sharpe). */
  ledger?: TrialLedger;
  lineage?: Lineage;
  software?: Partial<SoftwareIdentity>;
  generatedAt?: string;
};

/** Default data range: window plus warm-up, window-shift and ε* window-scan margins. */
export function defaultDataRange(config: RunConfig, perturbations: Perturbation[]): { from: string; to: string } {
  const range = requiredRange(config, perturbations, WARMUP_DAYS + 130);
  const to = new Date(Date.parse(range.to) + 130 * 86_400_000).toISOString().slice(0, 10);
  return { from: range.from, to };
}

export function investigate(input: InvestigationInput): EvidenceV3 {
  if (input.nullTwin !== false && input.nullTwin !== undefined) validateNullTwinOptions(input.nullTwin);
  const strategy = input.strategy ?? resolveStrategy(input.config.strategy);
  compileStrategy(strategy, input.config.params ?? {});
  const config: RunConfig = { ...input.config, strategy: strategy.id };
  // Check the claim itself. Warm-up and window shifts can reach before the anchor.
  if (input.data == null || input.data.provenance.mode === "controlled-synthetic") {
    if (toTime(config.start) > toTime(config.end)) throw new Error("start must not be after end.");
    if (config.start < CSP_ANCHOR) throw new Error(`Synthetic claims must start on or after ${CSP_ANCHOR}.`);
  }
  const perturbations = input.perturbations ?? standardSetV1();
  const data = input.data ?? (() => { const range = defaultDataRange(config, perturbations); return syntheticData(config.universe, range.from, range.to); })();
  const field = runField({ config, series: data.series, strategy, perturbations, rule: input.rule, runStartedAt: input.generatedAt });
  const axes = input.epsilon === false ? null : input.epsilon === true || input.epsilon === undefined ? AXES : input.epsilon;
  const epsilon = axes ? epsilonProfile(config, data.series, input.rule, strategy, axes) : null;
  const surface = input.surface ? survivalSurface(config, data.series, input.rule, strategy, input.surface === true ? DEFAULT_SURFACE : input.surface) : null;

  let statistics: EvidenceV3["statistics"] = null;
  if (field.baselineOutput) {
    const ledger = input.ledger ?? new TrialLedger();
    const metrics = field.baselineOutput.metrics;
    const sharpePerPeriod = metrics.sharpe / Math.sqrt(252);
    ledger.record(config, strategy.id, sharpePerPeriod, field.baselineOutput.observations, input.generatedAt);
    const twin = input.nullTwin === false ? null : (() => { try { return nullTwin(config, data.series, input.rule, strategy, input.nullTwin ?? { samples: 100 }); } catch { return null; } })();
    statistics = {
      deflatedSharpe: deflatedSharpe({ sharpePerPeriod, observations: field.baselineOutput.observations, skew: metrics.skew, kurtosis: metrics.kurtosis, trials: ledger.count, trialSharpeVariance: ledger.sharpeVariance() }),
      trialCount: ledger.count,
      trialHashes: ledger.trials.map((trial) => trial.configHash),
      nullTwin: summarizeNullTwin(twin),
    };
  }
  const verdict = { ...field.verdict };
  return createEvidence({
    claim: input.claim.slice(0, 500),
    falsification: (input.falsification ?? "").slice(0, 500),
    falsificationRule: input.rule,
    strategy,
    config,
    data: data.provenance,
    perturbations,
    runs: [field.baseline, ...field.perturbations],
    benchmark: field.benchmark,
    verdict,
    epsilon,
    surface,
    statistics,
    baselineLedger: field.baselineLedger,
    lineage: input.lineage ?? rootLineage(),
    limitations: [...EVIDENCE_LIMITATIONS_V3],
  }, { protocol: PROTOCOL_VERSION, engine: ENGINE_REVISION, ...input.software }, input.generatedAt);
}

/** The 30-second demo: a moving-average claim on the synthetic market. */
const quickstartInput: InvestigationInput = {
  claim: "A 20-day moving-average filter on SPY and QQQ stays profitable after realistic costs.",
  falsification: "Reject unless net return stays above 0% under every standard perturbation.",
  rule: { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" },
  config: { strategy: "moving-average-20", start: "2025-01-02", end: "2025-12-31", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 },
  nullTwin: { samples: 60, seed: "quickstart" },
};
export const QUICKSTART_INPUT: Readonly<InvestigationInput> = Object.freeze(quickstartInput);

export function quickstart(generatedAt = "2026-01-01T00:00:00.000Z"): EvidenceV3 {
  return investigate({ ...QUICKSTART_INPUT, generatedAt });
}

export { runEngine };
