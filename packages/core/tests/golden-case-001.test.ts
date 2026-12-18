import assert from "node:assert/strict";
import test from "node:test";
import { runBacktest as legacyRun, type Strategy as LegacyStrategy } from "./fixtures/instrument-backtest-legacy-v1.ts";
import { runEngine } from "../src/engine.ts";
import { cspSeries } from "../src/csp.ts";
import { mulberry32 } from "../src/pyrandom.ts";
import { V2_STRATEGY_IDS } from "../src/stdlib.ts";
import { toTime } from "../src/dates.ts";
import type { Series } from "../src/types.ts";
import referenceCase from "../../../apps/lab/data/cases/historical-sensitivity-001.json" with { type: "json" };

// Golden lock for case 001: the v3 engine running the stdlib DSL strategies
// must reproduce the original instrument engine exactly — every ledger entry,
// every metric — for the case-001 configuration and its five perturbations,
// on any data. Recorded case 001 used licensed bars that are not
// redistributable, so equivalence is proven on CSP-v1 and random walks.

function toLegacy(series: Series) {
  return Object.fromEntries(Object.entries(series).map(([symbol, bars]) => [symbol, bars.map((bar) => ({ timestamp: toTime(bar.date), close: bar.close }))]));
}

function randomSeries(symbols: string[], seed: number, start = "2025-06-02", days = 320): Series {
  const random = mulberry32(seed);
  const out: Series = {};
  for (const symbol of symbols) {
    let price = 50 + random() * 300;
    const bars = [];
    let time = toTime(start);
    for (let index = 0; index < days; index += 1, time += 86_400_000) {
      const day = new Date(time).getUTCDay();
      if (day === 0 || day === 6) continue;
      if (random() < 0.02) continue; // occasional missing bar to exercise date alignment
      price *= Math.exp((random() - 0.49) * 0.05);
      const date = new Date(time).toISOString().slice(0, 10);
      bars.push({ date, open: price, high: price, low: price, close: price, volume: 0 });
    }
    out[symbol] = bars;
  }
  return out;
}

function shift(date: string, days: number) {
  return new Date(toTime(date) + days * 86_400_000).toISOString().slice(0, 10);
}

function case001Runs() {
  const base = { start: referenceCase.start, end: referenceCase.end, universe: referenceCase.universe, fee: referenceCase.fee, slippage: referenceCase.slippage };
  const shiftedStart = shift(base.start, 30);
  const shiftedEnd = shift(base.end, 30);
  return [
    base,
    { ...base, fee: base.fee * 5 },
    { ...base, slippage: base.slippage * 5 },
    { ...base, start: shiftedStart, end: shiftedEnd },
    { ...base, universe: base.universe.slice(0, Math.max(1, Math.ceil(base.universe.length / 2))) },
    { ...base, fee: base.fee * 5, slippage: base.slippage * 5, start: shiftedStart, end: shiftedEnd },
  ];
}

function assertEquivalent(series: Series, legacyStrategy: LegacyStrategy, run: ReturnType<typeof case001Runs>[number], label: string) {
  const legacy = legacyRun({ ...run, strategy: legacyStrategy, id: "x", label: "x", changed: "x", color: "#fff" }, toLegacy(series));
  const v3 = runEngine({ ...run, strategy: V2_STRATEGY_IDS[legacyStrategy] }, series);
  assert.equal(v3.ledger.length, (legacy.ledger as unknown[]).length, `${label}: ledger length`);
  assert.deepEqual(v3.ledger, legacy.ledger, `${label}: ledger`);
  assert.equal(Number((v3.metrics.totalReturn * 100).toFixed(2)), legacy.returnPct, `${label}: returnPct`);
  assert.equal(Number(v3.metrics.sharpe.toFixed(3)), legacy.sharpe, `${label}: sharpe`);
  assert.equal(Number((v3.metrics.maxDrawdown * 100).toFixed(2)), legacy.drawdown, `${label}: drawdown`);
  assert.equal(Number((v3.metrics.annualizedVol * 100).toFixed(2)), legacy.annualizedVol, `${label}: vol`);
  assert.equal(Number(v3.turnover.toFixed(3)), legacy.turnover, `${label}: turnover`);
  assert.equal(Number((v3.cost * 100).toFixed(3)), legacy.costPct, `${label}: cost`);
}

void test("case 001 configuration is the recorded one", () => {
  assert.equal(referenceCase.strategy, "Momentum (2%)");
  assert.deepEqual(referenceCase.universe, ["SPY", "QQQ"]);
});

void test("v3 engine ≡ legacy instrument engine on CSP-v1 for case 001 and all five perturbations", () => {
  const series = cspSeries(["SPY", "QQQ"], "2025-06-01", "2026-04-15");
  case001Runs().forEach((run, index) => assertEquivalent(series, "Momentum (2%)", run, `run ${index}`));
});

void test("v3 engine ≡ legacy engine for all three instrument strategies on 12 random markets", () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    const series = randomSeries(["SPY", "QQQ", "IWM"], seed);
    for (const strategy of ["Buy & Hold", "Moving Average (20-day)", "Momentum (2%)"] as LegacyStrategy[]) {
      const runs = case001Runs().map((run) => ({ ...run, universe: seed % 2 ? ["SPY", "QQQ"] : ["SPY", "QQQ", "IWM"] }));
      runs.forEach((run, index) => assertEquivalent(series, strategy, run, `seed ${seed} ${strategy} run ${index}`));
    }
  }
});
