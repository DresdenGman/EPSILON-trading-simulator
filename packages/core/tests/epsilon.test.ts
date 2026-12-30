import assert from "node:assert/strict";
import { test } from "node:test";
import { describeAxis, epsilonProfile, makeProbe, survivalSurface, type AxisId, type SurfaceAxis } from "../src/epsilon.ts";
import { barsFrom } from "./helpers.ts";
import type { FalsificationRule, RunConfig, Series } from "../src/types.ts";
import type { StrategySpec } from "../src/dsl.ts";

const positive: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };

test("fee ε* brackets the analytical break-even of buy-and-hold", () => {
  // Constant +0.1%/day for 60 days; buy-and-hold pays fee once on day one.
  const series: Series = { A: barsFrom("2024-01-01", Array(120).fill(0.001)) };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-04-30", universe: ["A"], fee: 0.002, slippage: 0 };
  const profile = epsilonProfile(config, series, positive, undefined, ["fee", "slippage"]);
  const fee = profile.axes.find((axis) => axis.axis === "fee")!;
  const observations = makeProbe(series, positive).check(config);
  assert.equal(observations.pass, true);
  // Total = (1 + r - f)(1 + r)^(n-1) - 1 = 0  ⇒  f = 1 + r - (1 + r)^(1-n)
  const dates = series.A.filter((bar) => bar.date >= config.start && bar.date <= config.end).length;
  const breakEven = 1 + 0.001 - 1.001 ** (1 - dates);
  const multiplier = breakEven / config.fee;
  assert.equal(fee.status, "breaks");
  assert.ok(fee.bracket![0] <= multiplier && multiplier <= fee.bracket![1], `${multiplier} in ${fee.bracket}`);
  assert.ok(Math.abs(fee.epsilonStar! - multiplier) / multiplier < 1e-3);
  assert.equal(fee.nonMonotonic, false);
  const slippage = profile.axes.find((axis) => axis.axis === "slippage")!;
  assert.equal(slippage.status, "not-applicable");
  assert.match(describeAxis(fee), /ε\*\(fee\) = /);
});

test("lag axis detects a break at one bar and flags non-monotonicity", () => {
  // Alternating returns: yesterday's sign predicts the opposite today.
  const returns = Array.from({ length: 160 }, (_, i) => (i % 2 ? -0.01 : 0.0102));
  const series: Series = { A: barsFrom("2024-01-01", returns) };
  const strategy: StrategySpec = { id: "follow", name: "Follow", signal: "close[-1] > close[-2]" };
  const config: RunConfig = { strategy: "follow", start: "2024-02-01", end: "2024-06-28", universe: ["A"], fee: 0, slippage: 0 };
  const rule: FalsificationRule = { metric: "net_return", operator: "lt", threshold: 0, perturbationScope: "all" };
  const profile = epsilonProfile(config, series, rule, strategy, ["lag"]);
  const lag = profile.axes[0];
  assert.equal(profile.baselinePasses, true);
  assert.equal(lag.status, "breaks");
  assert.equal(lag.epsilonStar, 1);
  assert.equal(lag.nonMonotonic, true);
  assert.ok(lag.transitions > 1);
  assert.equal(profile.weakest?.axis, "lag");
});

test("lag axis reports the last lag actually reached when baseline lag hits the 20-bar cap", () => {
  const series: Series = { A: barsFrom("2024-01-01", Array(160).fill(0.002)) };
  const base: RunConfig = { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-06-28", universe: ["A"], fee: 0, slippage: 0 };

  const lag0 = epsilonProfile({ ...base, lag: 0 }, series, positive, undefined, ["lag"]).axes[0];
  assert.equal(lag0.status, "unbreakable");
  assert.equal(lag0.detail, "holds up to +10 bars");
  assert.equal(lag0.note, undefined);

  const lag15 = epsilonProfile({ ...base, lag: 15 }, series, positive, undefined, ["lag"]).axes[0];
  assert.equal(lag15.status, "unbreakable");
  assert.equal(lag15.detail, "holds up to +5 bars");
  assert.match(lag15.note ?? "", /stopped at \+5 bars/);

  const lag20 = epsilonProfile({ ...base, lag: 20 }, series, positive, undefined, ["lag"]).axes[0];
  assert.equal(lag20.status, "unbreakable");
  assert.equal(lag20.detail, "holds up to +0 bars");
  assert.match(lag20.note ?? "", /stopped at \+0 bars/);
});

test("drop-asset finds the asset the claim depends on", () => {
  const series: Series = {
    UP: barsFrom("2024-01-01", Array(120).fill(0.004)),
    DOWN: barsFrom("2024-01-01", Array(120).fill(-0.001)),
  };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-05-31", universe: ["UP", "DOWN"], fee: 0.0005, slippage: 0.01 };
  const drop = epsilonProfile(config, series, positive, undefined, ["drop-asset"]).axes[0];
  assert.equal(drop.status, "breaks");
  assert.equal(drop.detail, "UP");
});

test("window ε* is a real boundary: inside passes, at ε* fails", () => {
  const returns = Array.from({ length: 300 }, (_, i) => (i < 150 ? 0.002 : -0.004));
  const series: Series = { A: barsFrom("2024-01-01", returns) };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-05-31", universe: ["A"], fee: 0.0005, slippage: 0.01 };
  const window = epsilonProfile(config, series, positive, undefined, ["window"]).axes[0];
  assert.equal(window.status, "breaks");
  assert.equal(window.detail, "forward");
  const probe = makeProbe(series, positive);
  const shift = (days: number) => { const d = (s: string) => new Date(Date.parse(s) + days * 86_400_000).toISOString().slice(0, 10); return { ...config, start: d(config.start), end: d(config.end) }; };
  assert.equal(probe.check(shift(window.epsilonStar!)).pass, false);
  assert.equal(probe.check(shift(window.epsilonStar! - 1)).pass, true);
});

test("a baseline that cannot run marks every axis as an error", () => {
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-05-31", universe: ["MISSING"], fee: 0.001, slippage: 0.01 };
  const profile = epsilonProfile(config, {}, positive);
  assert.equal(profile.baselinePasses, null);
  assert.ok(profile.axes.every((axis) => axis.status === "error"));
  assert.equal(profile.weakest, null);
});

test("survival surface has the requested shape and a consistent rate", () => {
  const series: Series = { A: barsFrom("2024-01-01", Array(160).fill(0.0005)) };
  const config: RunConfig = { strategy: "moving-average-20", start: "2024-03-01", end: "2024-06-28", universe: ["A"], fee: 0.001, slippage: 0.01 };
  const surface = survivalSurface(config, series, positive, undefined, { x: { axis: "fee", values: [1, 10, 100] }, y: { axis: "lag", values: [0, 1] } });
  assert.equal(surface.cells.length, 2);
  assert.equal(surface.cells[0].length, 3);
  const passes = surface.cells.flat().filter((cell) => cell.pass).length;
  assert.equal(surface.survivalRate, Number((passes / surface.evaluated).toFixed(4)));
  assert.throws(() => survivalSurface(config, series, positive, undefined, { x: { axis: "fee", values: [1] }, y: { axis: "fee", values: [1] } }));
});

test("#163 an unknown epsilon axis is rejected, even when the baseline cannot run", () => {
  const series: Series = { A: barsFrom("2024-01-01", Array(120).fill(0.001)) };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-04-30", universe: ["A"], fee: 0.002, slippage: 0 };
  const expected = { message: 'Unknown epsilon axis "fees". Valid axes: fee, slippage, lag, window, drop-asset.' };
  assert.throws(() => epsilonProfile(config, series, positive, undefined, ["fee", "fees" as AxisId]), expected);
  assert.throws(() => epsilonProfile(config, {}, positive, undefined, ["fees" as AxisId]), expected);
});

test("#163 an unknown surface axis is rejected on either side", () => {
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-02-01", end: "2024-04-30", universe: ["A"], fee: 0.002, slippage: 0 };
  const lag: SurfaceAxis = { axis: "lag", values: [0] };
  // drop-asset is an epsilon axis but has no numeric values to put on a surface.
  for (const name of ["fees", "drop-asset"]) {
    const bad = { axis: name, values: [1] } as unknown as SurfaceAxis;
    const expected = { message: `Unknown surface axis "${name}". Valid axes: fee, slippage, lag, window.` };
    assert.throws(() => survivalSurface(config, {}, positive, undefined, { x: bad, y: lag }), expected);
    assert.throws(() => survivalSurface(config, {}, positive, undefined, { x: lag, y: bad }), expected);
  }
});
