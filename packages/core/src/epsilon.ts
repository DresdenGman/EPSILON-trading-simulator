import { runEngine } from "./engine.ts";
import { passesRule } from "./verdict.ts";
import { shiftDays } from "./dates.ts";
import type { StrategySpec } from "./dsl.ts";
import type { FalsificationRule, Metric, RunConfig, Series } from "./types.ts";

// ε* — the breaking distance of a claim.
//
// For each assumption axis, ε* is the smallest move away from the baseline at
// which the claim's rule stops holding on that single run. Each axis is first
// scanned on a coarse grid outward from the baseline, then the bracket between
// the last passing and first failing grid point is bisected. If the coarse
// scan shows more than one pass/fail transition, the axis is marked
// non-monotonic: ε* is still the first break, but a larger move may pass again,
// so "beyond ε* it always fails" must not be read into it.

export type AxisId = "fee" | "slippage" | "lag" | "window" | "drop-asset";
export const AXES: readonly AxisId[] = ["fee", "slippage", "lag", "window", "drop-asset"];

function assertKnownAxis(kind: "epsilon" | "surface", axis: string, valid: readonly string[]): void {
  if (!valid.includes(axis)) throw new Error(`Unknown ${kind} axis "${axis}". Valid axes: ${valid.join(", ")}.`);
}

export type AxisSample = { value: number | string; metric: number | null; pass: boolean | null; error?: string };

export type AxisProfile = {
  axis: AxisId;
  unit: string;
  status: "breaks" | "unbreakable" | "baseline-fails" | "not-applicable" | "error";
  /** Breaking distance in the axis unit (multiplier, bars, calendar days); null when it does not break. */
  epsilonStar: number | null;
  /** For drop-asset: the symbols whose removal breaks the claim. For window: "forward" / "backward". */
  detail: string | null;
  bracket: [number, number] | null;
  nonMonotonic: boolean;
  transitions: number;
  /** Heuristic 0–1 ranking of how close the axis is to breaking (1 = already broken). */
  fragility: number;
  scanned: AxisSample[];
  note?: string;
};

export type EpsilonProfile = {
  rule: FalsificationRule;
  baselineMetric: number | null;
  baselinePasses: boolean | null;
  axes: AxisProfile[];
  weakest: { axis: AxisId; fragility: number; epsilonStar: number | null; detail: string | null } | null;
  evaluations: number;
};

export const FEE_GRID = [1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
export const LAG_GRID = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const WINDOW_STEPS = [5, 10, 15, 20, 30, 45, 60, 90, 120];

function rawMetric(metric: Metric, totalReturn: number, drawdown: number, sharpe: number): number {
  if (metric === "max_drawdown") return drawdown * 100;
  if (metric === "sharpe") return sharpe;
  return totalReturn * 100;
}

export type Probe = { evaluations: number; check: (config: RunConfig) => AxisSample };

export function makeProbe(series: Series, rule: FalsificationRule, strategy?: StrategySpec): Probe {
  const probe: Probe = {
    evaluations: 0,
    check(config) {
      probe.evaluations += 1;
      try {
        const output = runEngine(config, series, strategy);
        const value = rawMetric(rule.metric, output.metrics.totalReturn, output.metrics.maxDrawdown, output.metrics.sharpe);
        return { value: 0, metric: value, pass: passesRule(value, rule) };
      } catch (error) {
        return { value: 0, metric: null, pass: null, error: error instanceof Error ? error.message : "failed" };
      }
    },
  };
  return probe;
}

function transitionsOf(samples: AxisSample[]): number {
  let count = 0;
  const passes = samples.filter((sample) => sample.pass !== null).map((sample) => sample.pass);
  for (let index = 1; index < passes.length; index += 1) if (passes[index] !== passes[index - 1]) count += 1;
  return count;
}

function scanContinuous(probe: Probe, axis: "fee" | "slippage", base: RunConfig): AxisProfile {
  const baseValue = axis === "fee" ? base.fee : base.slippage;
  const unit = "× baseline";
  if (!(baseValue > 0)) {
    return { axis, unit, status: "not-applicable", epsilonStar: null, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned: [], note: `Baseline ${axis} is 0, so multiplying it cannot change the result. Set a non-zero ${axis} to measure this axis.` };
  }
  const at = (multiplier: number) => ({ ...probe.check({ ...base, [axis]: baseValue * multiplier }), value: multiplier });
  const scanned = FEE_GRID.map(at);
  if (scanned[0].pass === false) return { axis, unit, status: "baseline-fails", epsilonStar: 0, detail: null, bracket: null, nonMonotonic: false, transitions: transitionsOf(scanned), fragility: 1, scanned };
  if (scanned[0].pass === null) return { axis, unit, status: "error", epsilonStar: null, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned, note: scanned[0].error };
  const firstFail = scanned.findIndex((sample) => sample.pass === false);
  const transitions = transitionsOf(scanned);
  if (firstFail < 0) return { axis, unit, status: "unbreakable", epsilonStar: null, detail: `holds up to ×${FEE_GRID[FEE_GRID.length - 1]}`, bracket: null, nonMonotonic: transitions > 1, transitions, fragility: 0, scanned };
  let low = FEE_GRID[firstFail - 1];
  let high = FEE_GRID[firstFail];
  for (let iteration = 0; iteration < 14; iteration += 1) {
    const mid = Math.sqrt(low * high);
    const sample = at(mid);
    if (sample.pass) low = mid; else high = mid;
  }
  const epsilonStar = Number(high.toPrecision(4));
  return {
    axis, unit, status: "breaks", epsilonStar, detail: null, bracket: [Number(low.toPrecision(6)), Number(high.toPrecision(6))],
    nonMonotonic: transitions > 1, transitions,
    fragility: Number(Math.max(0, 1 - Math.log(epsilonStar) / Math.log(FEE_GRID[FEE_GRID.length - 1])).toFixed(3)),
    scanned,
  };
}

function scanLag(probe: Probe, base: RunConfig): AxisProfile {
  const baseLag = base.lag ?? 0;
  const scanned = LAG_GRID.map((extra) => ({ ...probe.check({ ...base, lag: baseLag + extra }), value: extra }));
  const unit = "bars of extra signal delay";
  if (scanned[0].pass === false) return { axis: "lag", unit, status: "baseline-fails", epsilonStar: 0, detail: null, bracket: null, nonMonotonic: false, transitions: transitionsOf(scanned), fragility: 1, scanned };
  if (scanned[0].pass === null) return { axis: "lag", unit, status: "error", epsilonStar: null, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned, note: scanned[0].error };
  const usable: AxisSample[] = [];
  for (const sample of scanned) { if (sample.pass === null) break; usable.push(sample); }
  const limited = usable.length < scanned.length;
  const lastReached = usable[usable.length - 1].value as number;
  const note = limited ? `Some lagged runs could not run (lag cap reached); the scan stopped at +${lastReached} bars.` : undefined;
  const firstFail = usable.findIndex((sample) => sample.pass === false);
  const transitions = transitionsOf(usable);
  if (firstFail < 0) return { axis: "lag", unit, status: "unbreakable", epsilonStar: null, detail: `holds up to +${lastReached} bars`, bracket: null, nonMonotonic: transitions > 1, transitions, fragility: 0, scanned, ...(note ? { note } : {}) };
  const epsilonStar = usable[firstFail].value as number;
  return { axis: "lag", unit, status: "breaks", epsilonStar, detail: null, bracket: [usable[firstFail - 1].value as number, epsilonStar], nonMonotonic: transitions > 1, transitions, fragility: Number(Math.max(0, 1 - epsilonStar / 10).toFixed(3)), scanned, ...(note ? { note } : {}) };
}

function scanWindowDirection(probe: Probe, base: RunConfig, sign: 1 | -1) {
  const at = (days: number) => ({ ...probe.check({ ...base, start: shiftDays(base.start, sign * days), end: shiftDays(base.end, sign * days) }), value: sign * days });
  const scanned = WINDOW_STEPS.map(at);
  const usable: AxisSample[] = [];
  for (const sample of scanned) { if (sample.pass === null) break; usable.push(sample); }
  const firstFail = usable.findIndex((sample) => sample.pass === false);
  if (firstFail < 0) return { scanned, breakAt: null as number | null, bracket: null as [number, number] | null, transitions: transitionsOf(usable), limited: usable.length < scanned.length };
  let low = firstFail === 0 ? 0 : WINDOW_STEPS[firstFail - 1];
  let high = WINDOW_STEPS[firstFail];
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    const sample = at(mid);
    if (sample.pass === null) break;
    if (sample.pass) low = mid; else high = mid;
  }
  return { scanned, breakAt: high, bracket: [sign * low, sign * high] as [number, number], transitions: transitionsOf(usable), limited: usable.length < scanned.length };
}

function scanWindow(probe: Probe, base: RunConfig, baselinePass: boolean): AxisProfile {
  const unit = "calendar days of window shift";
  if (!baselinePass) return { axis: "window", unit, status: "baseline-fails", epsilonStar: 0, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 1, scanned: [] };
  const forward = scanWindowDirection(probe, base, 1);
  const backward = scanWindowDirection(probe, base, -1);
  const scanned = [...backward.scanned.slice().reverse(), { value: 0, metric: probe.check(base).metric, pass: true }, ...forward.scanned];
  const transitions = Math.max(forward.transitions, backward.transitions);
  const candidates = [
    forward.breakAt !== null ? { days: forward.breakAt, direction: "forward", bracket: forward.bracket } : null,
    backward.breakAt !== null ? { days: backward.breakAt, direction: "backward", bracket: backward.bracket } : null,
  ].filter(Boolean) as Array<{ days: number; direction: string; bracket: [number, number] | null }>;
  const note = forward.limited || backward.limited ? "Some shifted windows lacked enough data; the scan stopped at the data boundary." : undefined;
  if (!candidates.length) return { axis: "window", unit, status: "unbreakable", epsilonStar: null, detail: `holds within ±${WINDOW_STEPS[WINDOW_STEPS.length - 1]} days`, bracket: null, nonMonotonic: transitions > 1, transitions, fragility: 0, scanned, note };
  const nearest = candidates.sort((a, b) => a.days - b.days)[0];
  return {
    axis: "window", unit, status: "breaks", epsilonStar: nearest.days, detail: nearest.direction, bracket: nearest.bracket,
    nonMonotonic: transitions > 1, transitions,
    fragility: Number(Math.max(0, 1 - nearest.days / WINDOW_STEPS[WINDOW_STEPS.length - 1]).toFixed(3)), scanned, note,
  };
}

function scanDrop(probe: Probe, base: RunConfig, baselinePass: boolean): AxisProfile {
  const unit = "assets removed";
  if (base.universe.length < 2) return { axis: "drop-asset", unit, status: "not-applicable", epsilonStar: null, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned: [], note: "A one-asset universe has nothing to remove." };
  if (!baselinePass) return { axis: "drop-asset", unit, status: "baseline-fails", epsilonStar: 0, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 1, scanned: [] };
  const scanned = base.universe.map((symbol) => ({ ...probe.check({ ...base, universe: base.universe.filter((item) => item !== symbol) }), value: symbol }));
  const breakers = scanned.filter((sample) => sample.pass === false).map((sample) => String(sample.value));
  if (!breakers.length) return { axis: "drop-asset", unit, status: "unbreakable", epsilonStar: null, detail: "no single removal breaks it", bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned };
  return { axis: "drop-asset", unit, status: "breaks", epsilonStar: 1, detail: breakers.join(","), bracket: null, nonMonotonic: false, transitions: 0, fragility: Number((0.5 + 0.5 * breakers.length / base.universe.length).toFixed(3)), scanned };
}

export function epsilonProfile(base: RunConfig, series: Series, rule: FalsificationRule, strategy?: StrategySpec, axes: readonly AxisId[] = AXES): EpsilonProfile {
  for (const axis of axes) assertKnownAxis("epsilon", axis, AXES);
  const probe = makeProbe(series, rule, strategy);
  const baseline = probe.check(base);
  const baselinePass = baseline.pass === true;
  const profiles: AxisProfile[] = [];
  if (baseline.pass === null) {
    // The baseline itself could not run: no distance can be measured on any axis.
    const unitOf: Record<AxisId, string> = { fee: "× baseline", slippage: "× baseline", lag: "bars of extra signal delay", window: "calendar days of window shift", "drop-asset": "assets removed" };
    for (const axis of axes) profiles.push({ axis, unit: unitOf[axis], status: "error", epsilonStar: null, detail: null, bracket: null, nonMonotonic: false, transitions: 0, fragility: 0, scanned: [], note: `Baseline run failed: ${baseline.error ?? "unknown error"}` });
    return { rule, baselineMetric: null, baselinePasses: null, axes: profiles, weakest: null, evaluations: probe.evaluations };
  }
  for (const axis of axes) {
    if (axis === "fee" || axis === "slippage") profiles.push(scanContinuous(probe, axis, base));
    else if (axis === "lag") profiles.push(scanLag(probe, base));
    else if (axis === "window") profiles.push(scanWindow(probe, base, baselinePass));
    else profiles.push(scanDrop(probe, base, baselinePass));
  }
  const ranked = profiles.filter((profile) => profile.status === "breaks" || profile.status === "baseline-fails").sort((a, b) => b.fragility - a.fragility);
  return {
    rule,
    baselineMetric: baseline.metric,
    baselinePasses: baseline.pass,
    axes: profiles,
    weakest: ranked[0] ? { axis: ranked[0].axis, fragility: ranked[0].fragility, epsilonStar: ranked[0].epsilonStar, detail: ranked[0].detail } : null,
    evaluations: probe.evaluations,
  };
}

export function describeAxis(profile: AxisProfile): string {
  const name = { fee: "fee", slippage: "slippage", lag: "signal lag", window: "window shift", "drop-asset": "asset removal" }[profile.axis];
  switch (profile.status) {
    case "baseline-fails": return `ε*(${name}) = 0 — the baseline already fails the rule`;
    case "unbreakable": return `ε*(${name}) not reached — ${profile.detail}${profile.nonMonotonic ? " (non-monotonic)" : ""}`;
    case "not-applicable": return `ε*(${name}) not applicable — ${profile.note ?? ""}`;
    case "error": return `ε*(${name}) could not be computed — ${profile.note ?? ""}`;
    case "breaks": {
      const value = profile.axis === "fee" || profile.axis === "slippage" ? `${profile.epsilonStar}×`
        : profile.axis === "lag" ? `${profile.epsilonStar} bar${profile.epsilonStar === 1 ? "" : "s"}`
        : profile.axis === "window" ? `${profile.epsilonStar} days ${profile.detail}`
        : `drop ${profile.detail}`;
      return `ε*(${name}) = ${value}${profile.nonMonotonic ? " ⚠ non-monotonic" : ""}`;
    }
  }
}

// ---------- Two-dimensional survival surface ----------

export type SurfaceAxis = { axis: "fee" | "slippage" | "lag" | "window"; values: number[] };
const SURFACE_AXIS_IDS: ReadonlyArray<SurfaceAxis["axis"]> = ["fee", "slippage", "lag", "window"];
export type SurvivalSurface = {
  x: SurfaceAxis;
  y: SurfaceAxis;
  /** cells[yIndex][xIndex] */
  cells: Array<Array<{ metric: number | null; pass: boolean | null }>>;
  survivalRate: number;
  evaluated: number;
};

export const DEFAULT_SURFACE: { x: SurfaceAxis; y: SurfaceAxis } = {
  x: { axis: "fee", values: [1, 2, 3, 5, 8, 13, 21, 34] },
  y: { axis: "lag", values: [0, 1, 2, 3, 4, 5] },
};

function applyAxis(config: RunConfig, base: RunConfig, axis: SurfaceAxis["axis"], value: number): RunConfig {
  if (axis === "fee") return { ...config, fee: base.fee * value };
  if (axis === "slippage") return { ...config, slippage: base.slippage * value };
  if (axis === "lag") return { ...config, lag: (base.lag ?? 0) + value };
  return { ...config, start: shiftDays(base.start, value), end: shiftDays(base.end, value) };
}

export function survivalSurface(base: RunConfig, series: Series, rule: FalsificationRule, strategy?: StrategySpec, axes = DEFAULT_SURFACE): SurvivalSurface {
  for (const { axis } of [axes.x, axes.y]) assertKnownAxis("surface", axis, SURFACE_AXIS_IDS);
  if (axes.x.axis === axes.y.axis) throw new Error("Surface axes must differ.");
  if (axes.x.values.length * axes.y.values.length > 400) throw new Error("Surface is limited to 400 cells.");
  const probe = makeProbe(series, rule, strategy);
  let passing = 0;
  let evaluated = 0;
  const cells = axes.y.values.map((yValue) => axes.x.values.map((xValue) => {
    const config = applyAxis(applyAxis({ ...base }, base, axes.x.axis, xValue), base, axes.y.axis, yValue);
    const sample = probe.check(config);
    if (sample.pass !== null) { evaluated += 1; if (sample.pass) passing += 1; }
    return { metric: sample.metric === null ? null : Number(sample.metric.toFixed(4)), pass: sample.pass };
  }));
  return { x: axes.x, y: axes.y, cells, survivalRate: evaluated ? Number((passing / evaluated).toFixed(4)) : 0, evaluated };
}
