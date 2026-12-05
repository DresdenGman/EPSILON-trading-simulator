import assert from "node:assert/strict";
import test from "node:test";
import { runBacktest, type Bar, type RunConfig } from "../lib/backtest.ts";
import { makeSyntheticRuns } from "../lib/synthetic.ts";

function bars(closes: number[]): Bar[] {
  const start = Date.parse("2024-01-01T00:00:00Z");
  return closes.map((close, index) => ({ timestamp: start + index * 86_400_000, close }));
}

function config(strategy: RunConfig["strategy"], fee = 0): RunConfig {
  return { id: "baseline", label: "Baseline", changed: "None", color: "#fff", strategy, start: "2024-01-02", end: "2024-02-20", universe: ["TEST"], fee, slippage: 0 };
}

void test("momentum does not capture a same-day price shock", () => {
  const closes = [...Array(20).fill(100), 200, ...Array(30).fill(200)];
  const result = runBacktest(config("Momentum (2%)"), { TEST: bars(closes) });
  assert.equal(result.returnPct, 0);
});

void test("execution fees reduce net return", () => {
  const series = { TEST: bars(Array.from({ length: 51 }, (_, index) => 100 * 1.005 ** index)) };
  assert.ok(runBacktest(config("Buy & Hold", 0.001), series).returnPct < runBacktest(config("Buy & Hold"), series).returnPct);
});

void test("zero synthetic fees and slippage create zero cost perturbation", () => {
  const runs = makeSyntheticRuns({ strategy: "Buy & Hold", start: "2024-01-01", end: "2024-06-30", universe: "AAPL,MSFT", fee: 0, slippage: 0 });
  assert.equal(runs[1].returnPct, runs[0].returnPct);
  assert.equal(runs[2].returnPct, runs[0].returnPct);
});

void test("momentum compares the prior close with the close 20 bars back (19 intervals)", () => {
  // Index 1 dips to 97; everything else is 100. Only a window whose start is
  // closes[index - 20] === closes[1] sees a return above 2%, which happens at
  // index 21 (2024-01-22). A 20-interval return (closes[index - 21]) would first
  // trigger one bar later (2024-01-23), so this test pins the window. No
  // position is taken before index 20.
  const closes = [100, 97, ...Array(49).fill(100)];
  const result = runBacktest(config("Momentum (2%)"), { TEST: bars(closes) });
  const longDates = result.ledger.filter((entry) => entry.activePositions > 0).map((entry) => entry.date);
  assert.deepEqual(longDates, ["2024-01-22"]);
});
