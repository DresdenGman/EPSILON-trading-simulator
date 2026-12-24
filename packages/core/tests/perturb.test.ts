import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPerturbation, applyShocks, categoryOf, CATEGORIES, extendedSet, registerCustom, regimeEvents, requiredRange, standardSetV1, verifyRegistration, TAIL_PRESETS, type Edit, type Perturbation } from "../src/perturb.ts";
import { runField } from "../src/runner.ts";
import { barsFrom, trendSeries } from "./helpers.ts";
import type { RunConfig } from "../src/types.ts";

const base: RunConfig = { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-08-30", universe: ["AAA", "BBB"], fee: 0.001, slippage: 0.01 };
const series = trendSeries(["AAA", "BBB"], "2024-01-01", 260);

test("cost, timing, window and universe edits change the configuration", () => {
  const applied = applyPerturbation(base, series, { id: "j", label: "joint", edits: [{ category: "cost", fee: 5, slippage: 2 }, { category: "timing", lag: 2 }, { category: "window", shiftDays: 30 }, { category: "universe", mode: "drop", symbol: "BBB" }] });
  assert.equal(applied.config.fee, 0.005);
  assert.equal(applied.config.slippage, 0.02);
  assert.equal(applied.config.lag, 2);
  assert.equal(applied.config.start, "2024-03-31");
  assert.deepEqual(applied.config.universe, ["AAA"]);
  assert.equal(applied.series, series);
  assert.equal(categoryOf({ id: "j", label: "", edits: [{ category: "cost", fee: 2 }, { category: "timing", lag: 1 }] }), "joint");
});

test("scenario events spread a total move geometrically over trading days", () => {
  const flat = { X: barsFrom("2024-01-01", Array(40).fill(0)) };
  const applied = applyPerturbation({ ...base, universe: ["X"] }, flat, { id: "s", label: "s", edits: [{ category: "scenario", events: [{ code: "X", start: "2024-01-08", days: 14, impactPct: -20 }] }] });
  const closes = applied.series.X.map((bar) => bar.close);
  assert.ok(Math.abs(closes[closes.length - 1] / 100 - 0.8) < 1e-9);
  assert.equal(closes[0], 100);
  assert.equal(flat.X[39].close, 100, "input is not mutated");
});

test("regime templates translate offsets to events", () => {
  const events = regimeEvents("COVID-2020", "2024-02-01");
  assert.deepEqual(events.map((event) => [event.start, event.days, event.impactPct]), [["2024-02-01", 15, -25], ["2024-02-25", 10, -30]]);
});

test("tail draws are deterministic per seed and differ across seeds", () => {
  const p: Perturbation = { id: "t", label: "t", edits: [{ category: "tail", ...TAIL_PRESETS.aggressive, seeds: 5, quantile: 0.1 }] };
  const a = applyPerturbation(base, series, p, 1).series.AAA.map((bar) => bar.close);
  const b = applyPerturbation(base, series, p, 1).series.AAA.map((bar) => bar.close);
  const c = applyPerturbation(base, series, p, 2).series.AAA.map((bar) => bar.close);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.some((close, i) => close !== series.AAA[i].close));
});

test("custom perturbations must be registered before the run", () => {
  const edit = registerCustom({ category: "custom", label: "Higher fee", rationale: "Broker tier B", overrides: { fee: 0.003 } }, "2024-01-01T00:00:00.000Z");
  assert.equal(verifyRegistration(edit, "2024-01-02T00:00:00.000Z").ok, true);
  assert.equal(verifyRegistration(edit, "2023-12-31T00:00:00.000Z").ok, false);
  assert.equal(verifyRegistration({ ...edit, overrides: { fee: 0 } }, "2024-01-02T00:00:00.000Z").ok, false);
  const field = runField({ config: base, series, perturbations: [{ id: "c", label: "c", edits: [{ ...edit, overrides: { fee: 0 } }] }], rule: { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" }, runStartedAt: "2024-01-02T00:00:00.000Z" });
  assert.equal(field.perturbations[0].status, "failed");
  assert.equal(field.verdict.verdict, "inconclusive");
});

test("all eight categories run through the field", () => {
  const custom = registerCustom({ category: "custom", label: "c", rationale: "r", overrides: { lag: 1 } }, "2020-01-01T00:00:00.000Z");
  const set: Perturbation[] = [
    ...standardSetV1(),
    ...extendedSet(base.universe, base.start),
    { id: "custom", label: "custom", edits: [custom] },
  ];
  const categories = new Set(set.flatMap((p) => p.edits.map((e) => e.category)));
  assert.deepEqual([...categories].sort(), [...CATEGORIES].sort());
  const range = requiredRange(base, set, 45);
  assert.ok(range.from <= "2024-01-01");
  const field = runField({ config: base, series, perturbations: set, rule: { metric: "net_return", operator: "gt", threshold: -100, perturbationScope: "all" }, runStartedAt: "2024-01-02T00:00:00.000Z" });
  for (const run of field.perturbations) assert.equal(run.status, "succeeded", `${run.id}: ${run.error}`);
  const tail = field.perturbations.find((run) => run.id === "tail-default")!;
  assert.equal(tail.distribution?.seeds, 40);
  assert.ok(tail.distribution!.min <= tail.distribution!.median && tail.distribution!.median <= tail.distribution!.max);
  assert.equal(field.benchmark?.category, "benchmark");
});

test("invalid edits are rejected", () => {
  assert.throws(() => applyPerturbation(base, series, { id: "x", label: "x", edits: [{ category: "timing", lag: 1.5 }] }));
  assert.throws(() => applyPerturbation(base, series, { id: "x", label: "x", edits: [{ category: "universe", mode: "drop", symbol: "ZZZ" }] }));
  assert.throws(() => applyPerturbation(base, series, { id: "x", label: "x", edits: [{ category: "cost", fee: -1 }] }));
  assert.deepEqual(applyShocks([], new Map()), []);
});

test("unknown perturbation categories are rejected and make the field inconclusive", () => {
  const unknown = { category: "costs", fee: 2 } as unknown as Edit;
  assert.throws(
    () => applyPerturbation(base, series, { id: "x", label: "x", edits: [unknown] }),
    /Unknown perturbation category "costs"/,
  );
  const field = runField({
    config: base,
    series,
    perturbations: [{ id: "unknown", label: "Unknown category", edits: [unknown] }],
    rule: { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" },
    runStartedAt: "2024-01-02T00:00:00.000Z",
  });
  assert.equal(field.perturbations[0].status, "failed");
  assert.match(field.perturbations[0].error ?? "", /Unknown perturbation category "costs"/);
  assert.equal(field.verdict.verdict, "inconclusive");
});

test("cost edits without a multiplier and empty edit lists are rejected", () => {
  assert.throws(
    () => applyPerturbation(base, series, { id: "x", label: "x", edits: [{ category: "cost" }] }),
    /at least one of fee, slippage or minFee/,
  );
  assert.throws(
    () => applyPerturbation(base, series, { id: "x", label: "x", edits: [] }),
    /at least one edit/,
  );
  const field = runField({
    config: base,
    series,
    perturbations: [
      { id: "cost", label: "Empty cost", edits: [{ category: "cost" }] },
      { id: "empty", label: "Empty edits", edits: [] },
    ],
    rule: { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" },
    runStartedAt: "2024-01-02T00:00:00.000Z",
  });
  for (const run of field.perturbations) assert.equal(run.status, "failed");
  assert.equal(field.verdict.verdict, "inconclusive");
});
