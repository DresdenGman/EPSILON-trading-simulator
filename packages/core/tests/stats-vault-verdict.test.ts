import assert from "node:assert/strict";
import { test } from "node:test";
import { deflatedSharpe, expectedMaxSharpe, normalCdf, normalInv, nullTwin, probabilisticSharpe, TrialLedger } from "../src/stats.ts";
import { anchorVault, assertAccessible, openVault, redactSealed, sealVault, vaultStatus, VaultSealedError, type Preregistration } from "../src/vault.ts";
import { evaluate, ruleError } from "../src/verdict.ts";
import { investigate } from "../src/investigate.ts";
import { barsFrom } from "./helpers.ts";
import type { FalsificationRule, RunConfig, RunResult } from "../src/types.ts";

test("normal distribution helpers", () => {
  assert.ok(Math.abs(normalInv(0.975) - 1.959963984540054) < 1e-12);
  assert.ok(Math.abs(normalCdf(1) - 0.8413447460685429) < 1e-14);
  assert.ok(Math.abs(normalCdf(-5) - 2.866515718791939e-7) < 1e-20);
  for (const x of [-3, -1, 0, 0.5, 2.5]) assert.ok(Math.abs(normalInv(normalCdf(x)) - x) < 1e-10);
  assert.equal(probabilisticSharpe(0, 0, 100, 0, 3), 0.5);
});

test("deflated Sharpe: one trial equals PSR; many trials deflate", () => {
  const one = deflatedSharpe({ sharpePerPeriod: 0.1, observations: 250, skew: 0, kurtosis: 3, trials: 1, trialSharpeVariance: 0 });
  assert.equal(one.dsr, one.psr);
  const many = deflatedSharpe({ sharpePerPeriod: 0.1, observations: 250, skew: 0, kurtosis: 3, trials: 50, trialSharpeVariance: 0.003 });
  assert.ok(many.dsr < one.dsr);
  assert.ok(expectedMaxSharpe(100, 0.01) > expectedMaxSharpe(10, 0.01));
});

test("trial ledger counts distinct configurations only", () => {
  const ledger = new TrialLedger();
  const config: RunConfig = { strategy: "s", start: "2024-01-01", end: "2024-02-01", universe: ["A"], fee: 0, slippage: 0 };
  assert.equal(ledger.record(config, "s", 0.1, 100).added, true);
  assert.equal(ledger.record(config, "s", 0.1, 100).added, false);
  ledger.record({ ...config, fee: 0.001 }, "s", 0.05, 100);
  assert.equal(ledger.count, 2);
  assert.ok(ledger.sharpeVariance() > 0);
});

test("null twin is deterministic and separates drift from demeaned surrogates", () => {
  const series = { A: barsFrom("2024-01-01", Array.from({ length: 200 }, (_, i) => 0.003 + 0.01 * Math.sin(i * 1.3))) };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-09-30", universe: ["A"], fee: 0, slippage: 0 };
  const rule: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };
  const a = nullTwin(config, series, rule, undefined, { samples: 40, seed: "t" });
  const b = nullTwin(config, series, rule, undefined, { samples: 40, seed: "t" });
  assert.deepEqual(a, b);
  assert.ok(a.pValue < 0.1, `p=${a.pValue}`);
  const flip = nullTwin(config, series, rule, undefined, { samples: 40, seed: "t", method: "sign-flip" });
  assert.equal(flip.method, "sign-flip");
});

test("nullTwin rejects unknown methods and non-integer samples/blockSize while still clamping out-of-range integers", () => {
  const series = { A: barsFrom("2024-01-01", Array.from({ length: 200 }, (_, i) => 0.003 + 0.01 * Math.sin(i * 1.3))) };
  const config: RunConfig = { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-09-30", universe: ["A"], fee: 0, slippage: 0 };
  const rule: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };

  assert.throws(() => nullTwin(config, series, rule, undefined, { method: "bootstrp" as never }), /Unknown null-twin method "bootstrp"/);
  assert.throws(() => nullTwin(config, series, rule, undefined, { samples: 10.5 }), /samples.*integer/);
  assert.throws(() => nullTwin(config, series, rule, undefined, { samples: Number.NaN }), /samples.*integer/);
  assert.throws(() => nullTwin(config, series, rule, undefined, { samples: Number.POSITIVE_INFINITY }), /samples.*integer/);
  assert.throws(() => nullTwin(config, series, rule, undefined, { blockSize: 2.5 }), /blockSize.*integer/);
  assert.throws(() => nullTwin(config, series, rule, undefined, { blockSize: Number.NaN }), /blockSize.*integer/);

  const clamped = nullTwin(config, series, rule, undefined, { samples: 3, blockSize: 0, seed: "c" });
  assert.equal(clamped.samples, 10);
  assert.equal(clamped.blockSize, 1);
  const clampedHigh = nullTwin(config, series, rule, undefined, { samples: 10, blockSize: 100, seed: "c" });
  assert.equal(clampedHigh.blockSize, 60);
});

const prereg: Preregistration = {
  id: "TEST", version: "1", title: "t", createdAt: "2026-01-01T00:00:00Z", claim: "c", decisionRule: "d", protocol: {},
  windows: { primary: ["2026-03-02", "2026-05-29"], replication: ["2026-06-01", "2026-08-31"], selectionRule: "next quarter" },
  dataPolicy: { provider: "p", adjusted: true, snapshotRule: "s", missingData: "m" }, strongestCounterargument: "x", freezeRule: [],
};

test("vault seals future data until real time passes", () => {
  assert.throws(() => sealVault({ ...prereg, createdAt: "2026-04-01T00:00:00Z" }), /after the preregistration/);
  const vault = sealVault(prereg);
  assert.equal(vault.sealedFrom, "2026-03-02");
  assert.equal(vault.sealedUntil, "2026-08-31");
  assert.equal(vaultStatus(vault, new Date("2026-02-01")).state, "sealed");
  assert.throws(() => anchorVault(vault, { at: "2026-03-05T00:00:00Z", method: "git", reference: "x" }));
  const anchored = anchorVault(vault, { at: "2026-01-02T00:00:00Z", method: "git", reference: "abc" });
  assert.equal(vaultStatus(anchored, new Date("2026-07-01")).state, "awaiting-time");
  assert.throws(() => openVault(anchored, prereg, new Date("2026-07-01")), VaultSealedError);
  assert.throws(() => openVault(anchored, { ...prereg, claim: "changed" }, new Date("2026-09-02")), /does not match/);
  const config: RunConfig = { strategy: "s", start: "2026-01-02", end: "2026-04-01", universe: ["A"], fee: 0, slippage: 0 };
  assert.throws(() => assertAccessible(config, anchored), VaultSealedError);
  assert.doesNotThrow(() => assertAccessible({ ...config, end: "2026-03-01" }, anchored));
  const redacted = redactSealed({ A: barsFrom("2026-02-23", Array(10).fill(0)) }, anchored);
  assert.ok(redacted.A.every((bar) => bar.date < "2026-03-02"));
  const opened = openVault(anchored, prereg, new Date("2026-09-02"));
  assert.equal(vaultStatus(opened).state, "opened");
  assert.doesNotThrow(() => assertAccessible(config, opened));
});

function run(id: string, returnPct: number, extra: Partial<RunResult> = {}): RunResult {
  return { id, label: id, changed: "", category: "x", returnPct, sharpe: 0, drawdown: -1, annualizedVol: 1, observations: 30, turnover: 1, costPct: 0, trades: 3, path: [], status: "succeeded", ...extra };
}

test("verdict states", () => {
  const rule: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };
  assert.equal(evaluate([run("b", 1), run("p1", 1), run("p2", 2)], rule).verdict, "survives");
  assert.equal(evaluate([run("b", 1), run("p1", -1), run("p2", 2)], rule).verdict, "fragile");
  assert.equal(evaluate([run("b", 1), run("p1", -1), run("p2", -2)], rule).verdict, "rejected");
  assert.equal(evaluate([run("b", 1), run("p1", 1), run("p2", 0, { status: "failed" })], rule).verdict, "inconclusive");
  assert.equal(evaluate([run("b", 1, { trades: 0 }), run("p1", 1)], rule).verdict, "inconclusive");
  assert.equal(evaluate([run("b", 1), run("p1", -1), run("p2", 2)], { ...rule, perturbationScope: "any" }).verdict, "survives");
  const v = evaluate([run("b", 1), run("p1", -0.5), run("p2", -3)], rule);
  assert.equal(v.nearestFailure?.runId, "p1");
  assert.equal(v.largestSensitivity?.runId, "p2");
});

test("ruleError rejects impossible max_drawdown rules and accepts falsifiable ones", () => {
  const lt5 = ruleError({ metric: "max_drawdown", operator: "lt", threshold: 5, perturbationScope: "all" });
  assert.ok(lt5 && /zero or negative/.test(lt5) && /gt.*-5/.test(lt5), String(lt5));
  const lte15 = ruleError({ metric: "max_drawdown", operator: "lte", threshold: 15, perturbationScope: "all" });
  assert.ok(lte15 && /always passes/.test(lte15) && /gte.*-15/.test(lte15), String(lte15));
  const lte0 = ruleError({ metric: "max_drawdown", operator: "lte", threshold: 0, perturbationScope: "all" });
  assert.ok(lte0 && /always passes/.test(lte0) && /gte.*0/.test(lte0), String(lte0));
  const gt0 = ruleError({ metric: "max_drawdown", operator: "gt", threshold: 0, perturbationScope: "all" });
  assert.ok(gt0 && /never pass/.test(gt0) && /gte.*0/.test(gt0), String(gt0));
  const gt15 = ruleError({ metric: "max_drawdown", operator: "gt", threshold: 15, perturbationScope: "all" });
  assert.ok(gt15 && /never pass/.test(gt15) && /-15/.test(gt15), String(gt15));
  const gte15 = ruleError({ metric: "max_drawdown", operator: "gte", threshold: 15, perturbationScope: "all" });
  assert.ok(gte15 && /never pass/.test(gte15) && /gte.*-15/.test(gte15), String(gte15));

  for (const validRule of [
    { metric: "max_drawdown", operator: "gt", threshold: -15, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gte", threshold: -15, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gte", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "lt", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "lt", threshold: -15, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "lte", threshold: -15, perturbationScope: "all" },
    { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" },
    { metric: "sharpe", operator: "gt", threshold: 1, perturbationScope: "all" },
  ] as const) {
    assert.equal(ruleError(validRule), null, JSON.stringify(validRule));
  }
});

test("max_drawdown claims pass under mild drawdown and fail under heavy drawdown", () => {
  const baseConfig: RunConfig = { strategy: "moving-average-20", start: "2025-01-02", end: "2025-12-31", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 };
  const passing = investigate({
    claim: "Drawdown stays below 25%.",
    rule: { metric: "max_drawdown", operator: "gt", threshold: -25, perturbationScope: "all" },
    config: baseConfig,
    epsilon: false,
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(passing.verdict.verdict, "survives");
  assert.ok(passing.runs.every((item) => item.drawdown <= 0 && item.drawdown > -25));

  const failing = investigate({
    claim: "Drawdown stays below 5%.",
    rule: { metric: "max_drawdown", operator: "gt", threshold: -5, perturbationScope: "all" },
    config: { ...baseConfig, fee: 0.05 },
    epsilon: false,
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(failing.verdict.verdict, "rejected");
  assert.equal(failing.verdict.survivalCount, 0);
  assert.ok(failing.runs[0].drawdown < -50);
});
