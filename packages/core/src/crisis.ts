// Crisis challenge: a forward-only decision game on a synthetic market with a
// crisis-shaped shock replayed into it. The player sets one portfolio exposure
// (0–100%) per trading day without seeing the future; the game then scores the
// decisions with the composite score of the original desktop simulator
// (archive/mock.py _calculate_score) and, unlike the original, re-runs the same
// decisions under nearby assumptions so the player sees how fragile the score is.

import { cspSeries } from "./csp.ts";
import { shiftDays } from "./dates.ts";
import { computeMetrics } from "./engine.ts";
import { applyPerturbation, REGIME_TEMPLATES, type RegimeTemplate } from "./perturb.ts";
import type { CostModel, RawMetrics, Series } from "./types.ts";

export type CrisisPreset = {
  id: string;
  template: RegimeTemplate;
  name: string;
  description: string;
  universe: string[];
  /** Synthetic dates on which the shock shape is replayed (CSP-v1 starts 2020-01-01). */
  start: string;
  end: string;
  shockAnchor: string;
  cost: CostModel;
};

export const CRISIS_PRESETS: readonly CrisisPreset[] = [
  { id: "crisis-2008", template: "GFC-2008", name: "2008 Financial Crisis (shape)", description: "Two waves of selling: −15% over 30 days, then −20% over 20 days.", universe: ["SPY", "QQQ", "IWM"], start: "2024-01-02", end: "2024-06-28", shockAnchor: "2024-02-15", cost: { fee: 0.0005, slippage: 0.01 } },
  { id: "crisis-2020", template: "COVID-2020", name: "2020 COVID-19 shock (shape)", description: "A fast crash: −25% over 15 days, then −30% over 10 days.", universe: ["SPY", "QQQ", "IWM"], start: "2024-07-01", end: "2024-11-29", shockAnchor: "2024-08-12", cost: { fee: 0.0005, slippage: 0.01 } },
  { id: "crisis-2021", template: "TECH-2021", name: "2021 tech correction (shape)", description: "One slower leg: −12% over 20 days.", universe: ["QQQ", "AAPL", "MSFT"], start: "2025-01-02", end: "2025-05-30", shockAnchor: "2025-02-18", cost: { fee: 0.0005, slippage: 0.01 } },
];

export type CrisisMarket = { preset: CrisisPreset; series: Series; dates: string[] };

export function crisisMarket(preset: CrisisPreset): CrisisMarket {
  const base = cspSeries(preset.universe, shiftDays(preset.start, -10), preset.end);
  const applied = applyPerturbation(
    { strategy: "buy-and-hold", start: preset.start, end: preset.end, universe: preset.universe, ...preset.cost },
    base,
    { id: preset.id, label: preset.name, edits: [{ category: "regime", template: preset.template, anchor: preset.shockAnchor }] },
  );
  const counts = new Map<string, number>();
  for (const symbol of preset.universe) for (const bar of applied.series[symbol]) if (bar.date >= preset.start && bar.date <= preset.end) counts.set(bar.date, (counts.get(bar.date) ?? 0) + 1);
  const dates = [...counts.entries()].filter(([, count]) => count === preset.universe.length).map(([date]) => date).sort();
  return { preset, series: applied.series, dates };
}

export type Decision = { date: string; exposure: number };

export type ReplayResult = { metrics: RawMetrics; path: number[]; dailyReturns: number[]; trades: number; cost: number };

/**
 * Replay a schedule of exposures. The exposure chosen on day d (seeing closes
 * through d−1) earns the d−1 → d return of an equal-weight basket, less the
 * same cost model as the engine. `lag` delays every decision by whole days.
 */
export function replay(market: CrisisMarket, decisions: Decision[], cost: CostModel = market.preset.cost, lag = 0, series: Series = market.series): ReplayResult {
  const byDate = new Map(decisions.map((decision) => [decision.date, Math.min(1, Math.max(0, decision.exposure))]));
  const indexes = Object.fromEntries(market.preset.universe.map((symbol) => [symbol, new Map(series[symbol].map((bar, index) => [bar.date, index]))]));
  const schedule = market.dates.map((date) => byDate.get(date) ?? 0);
  const path = [100];
  const dailyReturns: number[] = [];
  let previous = 0;
  let trades = 0;
  let totalCost = 0;
  market.dates.forEach((date, dayIndex) => {
    const exposure = dayIndex - lag >= 0 ? schedule[dayIndex - lag] : 0;
    let marketReturn = 0;
    let slipCost = 0;
    for (const symbol of market.preset.universe) {
      const index = indexes[symbol].get(date) as number;
      const bars = series[symbol];
      if (index < 1) continue;
      marketReturn += bars[index].close / bars[index - 1].close - 1;
      slipCost += cost.slippage / Math.max(bars[index - 1].close, 0.01);
    }
    const count = market.preset.universe.length;
    marketReturn /= count;
    const turnover = Math.abs(exposure - previous);
    if (turnover > 0) trades += 1;
    const dayCost = turnover * (cost.fee + slipCost / count);
    totalCost += dayCost;
    const net = exposure * marketReturn - dayCost;
    dailyReturns.push(net);
    path.push(path[path.length - 1] * (1 + net));
    previous = exposure;
  });
  return { metrics: computeMetrics(dailyReturns, path), path, dailyReturns, trades, cost: totalCost };
}

export type Score = { total: number; grade: "S" | "A" | "B" | "C" | "D"; breakdown: Record<"return" | "sharpe" | "drawdown" | "winRate" | "profitFactor", { raw: number; normalized: number; weight: number }> };

function normalize(value: number, min: number, max: number, reverse = false) {
  const scaled = (value - min) / (max - min);
  return Math.max(0, Math.min(1, reverse ? 1 - scaled : scaled));
}

/** Composite score from archive/mock.py: weights 0.30/0.25/0.20/0.15/0.10. */
export function compositeScore(result: Pick<ReplayResult, "metrics" | "dailyReturns">): Score {
  const active = result.dailyReturns.filter((value) => value !== 0);
  const wins = active.filter((value) => value > 0);
  const gains = wins.reduce((sum, value) => sum + value, 0);
  const losses = -active.filter((value) => value < 0).reduce((sum, value) => sum + value, 0);
  const raw = {
    return: result.metrics.totalReturn * 100,
    sharpe: result.metrics.sharpe,
    drawdown: result.metrics.maxDrawdown * 100,
    winRate: active.length ? (wins.length / active.length) * 100 : 0,
    profitFactor: losses > 0 ? gains / losses : gains > 0 ? 5 : 0,
  };
  // Core stores drawdown as zero or negative; mock.py scored its size, so flip the sign.
  const breakdown = {
    return: { raw: raw.return, normalized: normalize(raw.return, -50, 100), weight: 0.3 },
    sharpe: { raw: raw.sharpe, normalized: normalize(raw.sharpe, -1, 3), weight: 0.25 },
    drawdown: { raw: raw.drawdown, normalized: normalize(-raw.drawdown, 0, 50, true), weight: 0.2 },
    winRate: { raw: raw.winRate, normalized: normalize(raw.winRate, 0, 100), weight: 0.15 },
    profitFactor: { raw: raw.profitFactor, normalized: normalize(raw.profitFactor, 0, 5), weight: 0.1 },
  };
  const total = Number((Object.values(breakdown).reduce((sum, item) => sum + item.weight * item.normalized, 0) * 100).toFixed(2));
  const grade = total >= 90 ? "S" : total >= 80 ? "A" : total >= 70 ? "B" : total >= 60 ? "C" : "D";
  return { total, grade, breakdown };
}

export type StressRow = { id: string; label: string; returnPct: number; score: number; grade: Score["grade"] };

/** Re-score the same decisions under nearby assumptions. */
export function stressDecisions(market: CrisisMarket, decisions: Decision[]): { base: StressRow; rows: StressRow[]; spread: number } {
  const row = (id: string, label: string, result: ReplayResult): StressRow => {
    const score = compositeScore(result);
    return { id, label, returnPct: Number((result.metrics.totalReturn * 100).toFixed(2)), score: score.total, grade: score.grade };
  };
  const cost = market.preset.cost;
  const base = row("base", "As played", replay(market, decisions));
  const rows = [
    row("fee-x5", "Fees ×5", replay(market, decisions, { ...cost, fee: cost.fee * 5 })),
    row("slip-x5", "Slippage ×5", replay(market, decisions, { ...cost, slippage: cost.slippage * 5 })),
    row("lag-1", "Every decision one day late", replay(market, decisions, cost, 1)),
    row("lag-2", "Every decision two days late", replay(market, decisions, cost, 2)),
  ];
  const scores = [base, ...rows].map((item) => item.score);
  return { base, rows, spread: Number((Math.max(...scores) - Math.min(...scores)).toFixed(2)) };
}

/** Reference players on the same market: always in, always out, and the shock-free counterfactual. */
export function references(market: CrisisMarket): StressRow[] {
  const all = (exposure: number) => market.dates.map((date) => ({ date, exposure }));
  const toRow = (id: string, label: string, result: ReplayResult): StressRow => {
    const score = compositeScore(result);
    return { id, label, returnPct: Number((result.metrics.totalReturn * 100).toFixed(2)), score: score.total, grade: score.grade };
  };
  const calm = cspSeries(market.preset.universe, shiftDays(market.preset.start, -10), market.preset.end);
  return [
    toRow("always-in", "Always 100% invested", replay(market, all(1))),
    toRow("always-out", "Always in cash", replay(market, all(0))),
    toRow("no-shock", "Always invested, shock removed", replay(market, all(1), market.preset.cost, 0, calm)),
  ];
}

export function templatePeriod(template: RegimeTemplate): [string, string] {
  return REGIME_TEMPLATES[template].period;
}
