import { digest } from "./hash.ts";
import { mulberry32, seedFromString } from "./pyrandom.ts";
import { runEngine } from "./engine.ts";
import { passesRule } from "./verdict.ts";
import type { StrategySpec } from "./dsl.ts";
import type { Bar, FalsificationRule, RunConfig, Series } from "./types.ts";

// ---------- Normal distribution ----------

/** erfc(z) for z ≥ 0: Taylor series of erf below 3, Lentz continued fraction above (relative error ~1e-15). */
function erfcPositive(z: number): number {
  if (z < 3) {
    let term = z;
    let sum = z;
    for (let n = 1; n < 200; n += 1) {
      term *= (-z * z) / n;
      const add = term / (2 * n + 1);
      sum += add;
      if (Math.abs(add) < 1e-17 * Math.abs(sum)) break;
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * sum;
  }
  // erfc(z) = exp(-z²)/√π · 1/(z + (1/2)/(z + 1/(z + (3/2)/(z + 2/(z + …)))))
  const tiny = 1e-300;
  let f = z;
  let c = z;
  let d = 0;
  for (let n = 1; n < 300; n += 1) {
    const a = n / 2;
    d = z + a * d;
    d = Math.abs(d) < tiny ? tiny : d;
    c = z + a / c;
    c = Math.abs(c) < tiny ? tiny : c;
    d = 1 / d;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-16) break;
  }
  return Math.exp(-z * z) / Math.sqrt(Math.PI) / f;
}

/** Standard normal CDF Φ(x), accurate to about 1e-15. */
export function normalCdf(x: number): number {
  if (Number.isNaN(x)) return Number.NaN;
  const z = Math.abs(x) / Math.SQRT2;
  const tail = erfcPositive(z) / 2;
  return x >= 0 ? 1 - tail : tail;
}

/** Φ⁻¹(p) — Acklam's rational approximation with one Halley refinement. */
export function normalInv(p: number): number {
  if (!(p > 0 && p < 1)) throw new Error("normalInv requires 0 < p < 1.");
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  let x: number;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  } else if (p <= 1 - low) {
    const q = p - 0.5;
    const r = q * q;
    x = ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  } else {
    const q = Math.sqrt(-2 * Math.log(1 - p));
    x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const e = normalCdf(x) - p;
  const u = e * Math.sqrt(2 * Math.PI) * Math.exp((x * x) / 2);
  return x - u / (1 + (x * u) / 2);
}

// ---------- Probabilistic and Deflated Sharpe ratio ----------
// Bailey & López de Prado (2012, 2014). All Sharpe ratios here are per
// period (daily), not annualized; skew is the third standardized moment and
// kurtosis the (non-excess) fourth.

export const EULER_GAMMA = 0.5772156649015329;

export function probabilisticSharpe(sr: number, benchmarkSr: number, observations: number, skew: number, kurtosis: number): number {
  if (observations < 2) return Number.NaN;
  const denominator = 1 - skew * sr + ((kurtosis - 1) / 4) * sr * sr;
  if (!(denominator > 0)) return Number.NaN;
  return normalCdf(((sr - benchmarkSr) * Math.sqrt(observations - 1)) / Math.sqrt(denominator));
}

/** Expected maximum Sharpe ratio among N independent null trials with variance `variance`. */
export function expectedMaxSharpe(trials: number, variance: number): number {
  if (trials <= 1 || !(variance > 0)) return 0;
  return Math.sqrt(variance) * ((1 - EULER_GAMMA) * normalInv(1 - 1 / trials) + EULER_GAMMA * normalInv(1 - 1 / (trials * Math.E)));
}

export type DeflatedSharpe = {
  trials: number;
  sharpePerPeriod: number;
  annualizedSharpe: number;
  /** Variance of per-period Sharpe ratios across the recorded trials. */
  trialSharpeVariance: number;
  /** Sharpe threshold a lucky best-of-N would reach by chance (per period). */
  expectedMaxNullSharpe: number;
  /** P(true Sharpe > 0) ignoring selection. */
  psr: number;
  /** P(true Sharpe > expected max of N nulls): the selection-adjusted confidence. */
  dsr: number;
  note: string;
};

export function deflatedSharpe(input: { sharpePerPeriod: number; observations: number; skew: number; kurtosis: number; trials: number; trialSharpeVariance: number }): DeflatedSharpe {
  const trials = Math.max(1, Math.floor(input.trials));
  // With one trial there is no selection; with several but no measurable
  // dispersion, fall back to the null-sampling variance 1/(T-1).
  const variance = trials > 1 ? (input.trialSharpeVariance > 0 ? input.trialSharpeVariance : 1 / Math.max(1, input.observations - 1)) : 0;
  const threshold = expectedMaxSharpe(trials, variance);
  return {
    trials,
    sharpePerPeriod: input.sharpePerPeriod,
    annualizedSharpe: input.sharpePerPeriod * Math.sqrt(252),
    trialSharpeVariance: variance,
    expectedMaxNullSharpe: threshold,
    psr: probabilisticSharpe(input.sharpePerPeriod, 0, input.observations, input.skew, input.kurtosis),
    dsr: probabilisticSharpe(input.sharpePerPeriod, threshold, input.observations, input.skew, input.kurtosis),
    note: trials > 1
      ? `${trials} configurations were tried in this session; the best of ${trials} pure-noise strategies would be expected to reach a daily Sharpe of ${threshold.toFixed(4)} by luck alone.`
      : "One configuration was tried, so no selection adjustment applies.",
  };
}

// ---------- Trial ledger ----------

export type Trial = { id: string; configHash: string; strategyId: string; sharpePerPeriod: number; observations: number; at: string };

/**
 * Every distinct configuration a person evaluates counts as a trial. The
 * ledger is append-only; re-running an identical configuration does not add a
 * trial (it would not add selection).
 */
export class TrialLedger {
  private entries: Trial[] = [];

  constructor(initial: Trial[] = []) {
    for (const trial of initial) this.entries.push(trial);
  }

  record(config: RunConfig, strategyId: string, sharpePerPeriod: number, observations: number, at = new Date().toISOString()): { trial: Trial; added: boolean } {
    const configHash = digest({ ...config, strategy: strategyId });
    const existing = this.entries.find((entry) => entry.configHash === configHash);
    if (existing) return { trial: existing, added: false };
    const trial = { id: `t${this.entries.length + 1}`, configHash, strategyId, sharpePerPeriod, observations, at };
    this.entries.push(trial);
    return { trial, added: true };
  }

  get trials(): readonly Trial[] { return this.entries; }
  get count(): number { return this.entries.length; }

  sharpeVariance(): number {
    const values = this.entries.map((entry) => entry.sharpePerPeriod).filter(Number.isFinite);
    if (values.length < 2) return 0;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  }

  toJSON(): Trial[] { return [...this.entries]; }
}

// ---------- Null twin ----------

export type NullMethod = "block-bootstrap" | "sign-flip";
export const NULL_METHODS: readonly NullMethod[] = ["block-bootstrap", "sign-flip"];
export type NullTwinOptions = { samples?: number; method?: NullMethod; blockSize?: number; seed?: string };
export type NullTwin = {
  method: NullMethod;
  samples: number;
  blockSize: number;
  seed: string;
  observed: number;
  nullValues: number[];
  /** One-sided p: share of null runs at least as favourable to the claim as the observed run. */
  pValue: number;
  nullPassRate: number;
  failedSamples: number;
};

export function validateNullTwinOptions(options: NullTwinOptions = {}): { method: NullMethod; samples: number; blockSize: number; seed?: string } {
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    throw new Error("Invalid nullTwin options: expected an object.");
  }
  const method = options.method ?? "block-bootstrap";
  if (!NULL_METHODS.includes(method)) {
    throw new Error(`Unknown null-twin method "${String(method)}". Expected one of: ${NULL_METHODS.join(", ")}.`);
  }
  const rawSamples = options.samples ?? 200;
  if (typeof rawSamples !== "number" || !Number.isInteger(rawSamples)) {
    throw new Error(`Invalid null-twin samples ${JSON.stringify(options.samples)}: expected an integer.`);
  }
  const rawBlockSize = options.blockSize ?? 5;
  if (typeof rawBlockSize !== "number" || !Number.isInteger(rawBlockSize)) {
    throw new Error(`Invalid null-twin blockSize ${JSON.stringify(options.blockSize)}: expected an integer.`);
  }
  return {
    method,
    samples: Math.min(Math.max(rawSamples, 10), 2000),
    blockSize: Math.min(Math.max(rawBlockSize, 1), 60),
    seed: options.seed,
  };
}

function surrogateBars(bars: Bar[], method: NullMethod, blockSize: number, random: () => number): Bar[] {
  if (bars.length < 3) return bars;
  const logReturns = bars.slice(1).map((bar, index) => Math.log(bar.close / bars[index].close));
  const n = logReturns.length;
  const mean = logReturns.reduce((sum, value) => sum + value, 0) / n;
  const out: number[] = [];
  if (method === "sign-flip") {
    // Demeaned returns with random signs: keeps magnitudes and volatility
    // clustering, removes any directional or autocorrelated signal.
    for (const value of logReturns) out.push((value - mean) * (random() < 0.5 ? -1 : 1));
  } else {
    // Stationary block bootstrap (Politis & Romano) of demeaned returns:
    // keeps short-range dependence, removes drift and long-range structure.
    let position = Math.floor(random() * n);
    while (out.length < n) {
      out.push(logReturns[position] - mean);
      position = random() < 1 / blockSize ? Math.floor(random() * n) : (position + 1) % n;
    }
  }
  let close = bars[0].close;
  return bars.map((bar, index) => {
    if (index > 0) close *= Math.exp(out[index - 1]);
    return { ...bar, open: close, high: close, low: close, close };
  });
}

export function nullTwin(config: RunConfig, series: Series, rule: FalsificationRule, strategy: StrategySpec | undefined, options: NullTwinOptions = {}): NullTwin {
  const { method, samples, blockSize, seed: explicitSeed } = validateNullTwinOptions(options);
  const seed = explicitSeed ?? digest({ config, method, blockSize }).slice(0, 16);
  const value = (cfg: RunConfig, data: Series) => {
    const output = runEngine(cfg, data, strategy);
    return rule.metric === "max_drawdown" ? output.metrics.maxDrawdown * 100 : rule.metric === "sharpe" ? output.metrics.sharpe : output.metrics.totalReturn * 100;
  };
  const observed = value(config, series);
  const random = mulberry32(seedFromString(seed));
  const nullValues: number[] = [];
  let failedSamples = 0;
  for (let sample = 0; sample < samples; sample += 1) {
    const surrogate = Object.fromEntries(config.universe.map((symbol) => [symbol, surrogateBars(series[symbol] ?? [], method, blockSize, random)]));
    try { nullValues.push(value(config, surrogate)); } catch { failedSamples += 1; }
  }
  const higher = rule.operator === "gt" || rule.operator === "gte";
  const asGood = nullValues.filter((item) => (higher ? item >= observed : item <= observed)).length;
  return {
    method,
    samples,
    blockSize,
    seed,
    observed,
    nullValues: nullValues.map((item) => Number(item.toFixed(4))),
    pValue: Number(((1 + asGood) / (nullValues.length + 1)).toFixed(4)),
    nullPassRate: nullValues.length ? Number((nullValues.filter((item) => passesRule(item, rule)).length / nullValues.length).toFixed(4)) : 0,
    failedSamples,
  };
}
