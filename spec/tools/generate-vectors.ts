// Regenerate the conformance vectors from the TypeScript reference engine:
//   node spec/tools/generate-vectors.ts
// Every conforming engine must reproduce these files within the tolerances in
// spec/CONFORMANCE.md. CI regenerates them and fails on any difference.

import { writeFileSync } from "node:fs";
import { cspHistory } from "../../packages/core/src/csp.ts";
import { digest, sha256Hex, stableStringify } from "../../packages/core/src/hash.ts";
import { evaluate, parse, type StrategySpec } from "../../packages/core/src/dsl.ts";
import { deflatedSharpe, nullTwin } from "../../packages/core/src/stats.ts";
import { mulberry32, seedFromString } from "../../packages/core/src/pyrandom.ts";
import { runEngine, type EngineOutput } from "../../packages/core/src/engine.ts";
import type { MembershipEvent } from "../../packages/core/src/membership.ts";
import { survivalSurface, type SurfaceAxis } from "../../packages/core/src/epsilon.ts";
import { STDLIB } from "../../packages/core/src/stdlib.ts";
import { extendedSet, registerCustom, standardSetV1, type Edit, type RegimeTemplate, type TailModel } from "../../packages/core/src/perturb.ts";
import { runField } from "../../packages/core/src/runner.ts";
import { epsilonProfile } from "../../packages/core/src/epsilon.ts";
import { syntheticData } from "../../packages/core/src/data.ts";
import type { FalsificationRule, RunConfig } from "../../packages/core/src/types.ts";

const out = new URL("../vectors/", import.meta.url);
const write = (name: string, value: unknown) => writeFileSync(new URL(name, out), JSON.stringify(value, null, 1) + "\n");

// ---------- canonical JSON + SHA-256 ----------
const hashValues: unknown[] = [
  {},
  [],
  { b: 1, a: 2 },
  { z: [3, 2, 1], a: { y: null, x: true, w: false } },
  { numbers: [0, -0, 1, -1, 0.1, 0.5, 1 / 3, 1e-7, 1.5e-7, 123e-20, 1e21, 1e20, 123456789012345680000, 5e-324, 1.7976931348623157e308, 100, 2.5, -2.5e-9] },
  { strings: ["", "plain", "quote\"back\\slash", "tab\tnew\nline\r", "\u0001\u001f", "é ü ß", "ε* Жש 한글 ∑", "😀 astral", "  "] },
  { "é": 1, "e": 2, "E": 3, "😀": 4, "￿": 5, "_": 6, "10": 7, "9": 8 },
  { nested: { deeper: { deepest: [{ b: 2, a: 1 }] } } },
];
write("hash.json", { description: "Canonical JSON (keys sorted by UTF-16 code unit; ECMAScript number formatting) and SHA-256.", cases: hashValues.map((value) => ({ value, canonical: stableStringify(value), sha256: digest(value) })), sha256Strings: ["", "abc", "a".repeat(200), "ε"].map((text) => ({ text, sha256: sha256Hex(text) })) });

// ---------- CSP-v1 ----------
const cspCases = [["AAPL", "2020-01-01", "2020-03-31"], ["SPY", "2024-12-20", "2025-01-10"], ["BRK.B", "2026-06-01", "2026-06-30"], ["Q", "2021-02-26", "2021-03-03"]] as const;
write("csp.json", {
  description: "CSP-v1 controlled synthetic bars. Values must match exactly (they are rounded to cents; volume is an integer).",
  cases: cspCases.map(([symbol, start, end]) => {
    const bars = cspHistory(symbol, start, end);
    return { symbol, start, end, count: bars.length, sha256: digest(bars), first: bars[0], last: bars[bars.length - 1] };
  }),
});

// ---------- Null twin ----------
{
  const start = "2025-01-02", end = "2025-06-30", dataFrom = "2024-10-01";
  const costs = { start, end, fee: 0.0005, slippage: 0.01 };
  // Reads open, high, low and volume, so it depends on which surrogate prices are flattened.
  const channel: StrategySpec = {
    id: "channel-midpoint", name: "Channel midpoint",
    signal: "close >= open and close > (highest(high, 10) + lowest(low, 10)) / 2 and volume > sma(volume, 20) * 0.9",
  };
  const run = (config: RunConfig, rule: FalsificationRule, options: Parameters<typeof nullTwin>[4], strategy?: StrategySpec) => ({
    config, rule, options, strategy,
    expected: nullTwin(config, syntheticData(config.universe, dataFrom, end).series, rule, strategy, options),
  });
  write("null-twin.json", {
    description: "mulberry32 streams, and null twins on CSP-v1 data [dataFrom, end]. Omitted options use the defaults; a case without a strategy resolves config.strategy from stdlib.json.",
    dataFrom,
    // The second seed has a two-byte character and a surrogate pair: hashing reads UTF-16 code units.
    generator: ["null-twin", "ε* 😀"].map((seed) => {
      const random = mulberry32(seedFromString(seed));
      return { seed, state: seedFromString(seed), values: Array.from({ length: 10 }, () => random()) };
    }),
    cases: [
      run({ strategy: "moving-average-20", universe: ["SPY"], ...costs }, { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" }, { samples: 20, method: "block-bootstrap", seed: "one-asset" }),
      // No seed: it is derived from the config, the default method and the clamped block size. Samples are clamped to 10.
      run({ strategy: "momentum-2pct", params: { lookback: 10, threshold: 0 }, lag: 1, universe: ["SPY", "AMD"], ...costs }, { metric: "sharpe", operator: "gte", threshold: 0, perturbationScope: "all" }, { samples: 5, blockSize: 100 }),
      run({ strategy: "buy-and-hold", universe: ["AAPL", "MSFT"], ...costs }, { metric: "net_return", operator: "lt", threshold: 0, perturbationScope: "all" }, { samples: 15, method: "block-bootstrap", blockSize: 2, seed: "ε* 😀" }),
      run({ strategy: "channel-midpoint", universe: ["SPY", "QQQ"], ...costs }, { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" }, { samples: 20, method: "sign-flip", seed: "two-assets" }, channel),
      run({ strategy: "buy-and-hold", universe: ["TSLA"], ...costs }, { metric: "max_drawdown", operator: "lte", threshold: -10, perturbationScope: "all" }, { samples: 15, method: "sign-flip", seed: "one-asset" }),
    ],
  });
}

// ---------- DSL ----------
const bars = cspHistory("MSFT", "2024-01-01", "2024-06-28");
const arrays = { open: bars.map((b) => b.open), high: bars.map((b) => b.high), low: bars.map((b) => b.low), close: bars.map((b) => b.close), volume: bars.map((b) => b.volume) };
const expressions = [
  "close", "close[-1]", "close[-k]", "sma(close, 20)", "highest(high, 10) - lowest(low, 10)", "stdev(close, 15)", "ret(5)",
  "close[-1] / close[-20] - 1 > 0.02", "abs(ret(3)) < 0.05 and not (close > sma(close, 50))", "min(close, open) * 2 - max(high, low)",
  "volume / sma(volume, 5)", "-close[-2] + 3 * 4 / 2", "close[-1] == close[-1] or 0", "1 / 0", "not (1 / 0)", "(1 / 0) and 1", "sma(close, 130)",
];
const anchors = [25, 60, 120];
const dslCases = [];
for (const source of expressions) for (const anchor of anchors) {
  let value: number | string;
  try {
    const result = evaluate(parse(source), { bars: arrays, anchor, params: { k: 3 } });
    value = Number.isNaN(result) ? "NaN" : result;
  } catch (error) { value = (error as Error).constructor.name === "InsufficientHistory" ? "insufficient-history" : "error"; }
  dslCases.push({ source, anchor, value });
}
const invalid = ["close >", "sma(close)", "sma(1, 2)", "foo(1)", "(1", "1 $ 2", "close[1][2]", "and", "ret(1, 2)"];
write("dsl.json", { description: "DSL evaluation on CSP-v1 MSFT 2024-01-01..2024-06-28 with params {k: 3}. 'insufficient-history' means flat (warm-up); NaN is reported as the string NaN.", series: { symbol: "MSFT", start: "2024-01-01", end: "2024-06-28" }, params: { k: 3 }, cases: dslCases, invalid });

{
  // Inputs use per-period Sharpe and non-excess kurtosis.
  const inputs = [
    { sharpePerPeriod: 0.1, observations: 252, skew: 0, kurtosis: 3, trials: 1, trialSharpeVariance: 0.01 },
    { sharpePerPeriod: 0.12, observations: 252, skew: 0, kurtosis: 3, trials: 5, trialSharpeVariance: 0 },
    { sharpePerPeriod: 0.2, observations: 504, skew: -0.8, kurtosis: 6, trials: 50, trialSharpeVariance: 0.002 },
    { sharpePerPeriod: 0.3, observations: 1000, skew: 0.5, kurtosis: 5, trials: 1000, trialSharpeVariance: 0.001 },
    { sharpePerPeriod: -0.15, observations: 120, skew: -1.5, kurtosis: 9, trials: 12, trialSharpeVariance: 0.004 },
    { sharpePerPeriod: 0.05, observations: 30, skew: 0, kurtosis: 3, trials: 0.8, trialSharpeVariance: 1 },
    { sharpePerPeriod: 0.1, observations: 1, skew: 0, kurtosis: 3, trials: 2, trialSharpeVariance: 0 },
    { sharpePerPeriod: 1, observations: 20, skew: 2, kurtosis: 3, trials: 3, trialSharpeVariance: 0.1 },
  ];
  const cases = inputs.map((input) => {
    const result = Object.fromEntries(
      Object.entries(deflatedSharpe(input)).map(([key, value]) => [
        key, typeof value === "number" && Number.isNaN(value) ? "NaN" : value,
      ]),
    );
    return { input, result };
  });
  write("stats.json", { description: "Deflated Sharpe ratios with per-period inputs and non-excess kurtosis.", cases });
}

// ---------- Engine ----------
const engineRecord = (output: EngineOutput, pick: number[]) => ({
  metrics: output.metrics, observations: output.observations, trades: output.trades, turnover: output.turnover, cost: output.cost,
  finalPath: output.path[output.path.length - 1], ledgerSample: pick.map((index) => ({ index, ...output.ledger[index] })),
});
const engineConfigs: Array<RunConfig & { dataFrom: string }> = [
  { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-12-31", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01, dataFrom: "2024-01-01" },
  { strategy: "moving-average-20", start: "2024-03-01", end: "2024-12-31", universe: ["SPY", "QQQ", "IWM"], fee: 0.001, slippage: 0.02, dataFrom: "2024-01-01" },
  { strategy: "momentum-2pct", start: "2025-09-01", end: "2026-02-27", universe: ["SPY", "QQQ"], fee: 0.0001, slippage: 0.01, dataFrom: "2025-06-01" },
  { strategy: "momentum-2pct", params: { lookback: 10, threshold: 0 }, lag: 2, start: "2025-01-02", end: "2025-06-30", universe: ["NVDA"], fee: 0.0003, slippage: 0.05, dataFrom: "2024-10-01" },
  { strategy: "legacy-example-moving-average", start: "2024-03-01", end: "2024-09-30", universe: ["AAPL", "MSFT"], fee: 0.0001, slippage: 0.01, dataFrom: "2024-01-01" },
  { strategy: "legacy-service-ma-crossover", start: "2024-03-01", end: "2024-09-30", universe: ["AAPL", "MSFT", "NVDA"], fee: 0.0001, slippage: 0.01, dataFrom: "2024-01-01" },
  { strategy: "legacy-service-momentum", start: "2026-01-01", end: "2026-03-31", universe: ["AAPL", "MSFT", "NVDA"], fee: 0.0001, slippage: 0.01, minFee: 1, capital: 100000, dataFrom: "2025-11-01" },
  { strategy: "legacy-service-buy-and-hold", start: "2024-03-01", end: "2024-06-28", universe: ["SPY", "QQQ"], fee: 0.0001, slippage: 0.01, dataFrom: "2024-01-01" },
];
write("engine.json", {
  description: "Weight-engine runs on CSP-v1 data [dataFrom, end]. Floating-point results must agree within the tolerances of spec/CONFORMANCE.md.",
  cases: engineConfigs.map(({ dataFrom, ...config }) => {
    const { series } = syntheticData(config.universe, dataFrom, config.end);
    const output = runEngine(config, series);
    const pick = [0, 1, Math.floor(output.ledger.length / 2), output.ledger.length - 1];
    return { config, dataFrom, ...engineRecord(output, pick) };
  }),
});

// ---------- Point-in-time membership ----------
{
  const window = { start: "2024-03-01", end: "2024-12-31", fee: 0.001, slippage: 0.02 };
  const universe = ["SPY", "QQQ", "IWM"];
  const founding: MembershipEvent[] = universe.map((symbol) => ({ date: "2024-01-01", symbol, action: "in" }));
  const [spy, qqq, iwm] = founding;
  const qqqOut: MembershipEvent = { date: "2024-06-14", symbol: "QQQ", action: "out" };
  const iwmIn: MembershipEvent = { date: "2024-08-01", symbol: "IWM", action: "in" };
  type MembershipCase = { id: string; config: RunConfig; membership: MembershipEvent[]; lastBar?: Record<string, string>; missingBar?: { symbol: string; date: string } };
  const cases: MembershipCase[] = [
    { id: "all-members-throughout", config: { strategy: "moving-average-20", ...window, universe }, membership: founding },
    { id: "exit-and-entry", config: { strategy: "buy-and-hold", ...window, universe }, membership: [spy, qqq, qqqOut, iwmIn], lastBar: { QQQ: "2024-06-14" } },
    { id: "exit-and-entry-min-fee", config: { strategy: "buy-and-hold", ...window, universe, minFee: 50, capital: 50_000 }, membership: [spy, qqq, qqqOut, iwmIn], lastBar: { QQQ: "2024-06-14" } },
    { id: "re-entry-stateful", config: { strategy: "legacy-service-ma-crossover", ...window, universe }, membership: [...founding, qqqOut, { date: "2024-09-16", symbol: "QQQ", action: "in" }] },
    { id: "lag", config: { strategy: "momentum-2pct", ...window, universe, lag: 2 }, membership: [spy, qqq, qqqOut, iwmIn] },
    { id: "weekend-event", config: { strategy: "buy-and-hold", ...window, universe: ["SPY", "QQQ"] }, membership: [spy, qqq, { ...qqqOut, date: "2024-06-15" }] },
    { id: "member-without-a-bar", config: { strategy: "buy-and-hold", ...window, universe }, membership: founding, missingBar: { symbol: "QQQ", date: "2024-06-14" } },
    { id: "prices-stop-before-the-exit", config: { strategy: "buy-and-hold", ...window, universe }, membership: [spy, qqq, iwm, qqqOut], lastBar: { QQQ: "2024-06-13" } },
    { id: "prices-stop-while-lag-holds", config: { strategy: "buy-and-hold", ...window, universe, lag: 1 }, membership: [spy, qqq, iwm, qqqOut], lastBar: { QQQ: "2024-06-14" } },
    { id: "member-outside-the-universe", config: { strategy: "buy-and-hold", ...window, universe: ["SPY", "IWM"] }, membership: [...founding, qqqOut] },
    { id: "symbol-without-events", config: { strategy: "buy-and-hold", ...window, universe }, membership: [spy, qqq] },
    { id: "no-members", config: { strategy: "buy-and-hold", ...window, universe: ["IWM"] }, membership: [iwmIn] },
  ];
  const dataFrom = "2024-01-01";
  write("membership.json", {
    description: "Weight-engine runs with point-in-time membership events on CSP-v1 data [dataFrom, end]. The membership is simulated. lastBar cuts a symbol's bars after a date and missingBar removes one bar. Failed runs match on status, not on the error message.",
    dataFrom,
    cases: cases.map((item) => {
      const { config, membership, lastBar = {}, missingBar } = item;
      const { series } = syntheticData(config.universe, dataFrom, config.end);
      for (const [symbol, last] of Object.entries(lastBar)) series[symbol] = series[symbol].filter((bar) => bar.date <= last);
      if (missingBar) series[missingBar.symbol] = series[missingBar.symbol].filter((bar) => bar.date !== missingBar.date);
      let output: EngineOutput;
      try { output = runEngine(config, series, undefined, { membership }); } catch { return { ...item, status: "failed" }; }
      // The first and last sessions, and those on both sides of each change.
      const last = output.ledger.length - 1;
      const changes = membership.filter((event) => event.date >= config.start)
        .map((event) => output.ledger.findIndex((entry) => entry.date >= event.date) + 1 + (config.lag ?? 0));
      const pick = [...new Set([0, ...changes.flatMap((index) => [index - 1, index]), last])].sort((a, b) => a - b);
      return { ...item, status: "succeeded", ...engineRecord(output, pick) };
    }),
  });
}

// ---------- Survival surface ----------
{
  const config: RunConfig = { strategy: "momentum-2pct", params: { lookback: 10, threshold: 0 }, lag: 2, start: "2025-01-02", end: "2025-06-30", universe: ["NVDA"], fee: 0.0003, slippage: 0.05 };
  const dataFrom = "2024-10-01";
  const { series } = syntheticData(config.universe, dataFrom, config.end);
  const grid = (rule: FalsificationRule, axes?: { x: SurfaceAxis; y: SurfaceAxis }) => ({
    rule, axes, expected: survivalSurface(config, series, rule, undefined, axes),
  });
  write("surface.json", {
    description: "Survival surfaces on synthetic CSP-v1 data [dataFrom, end]. Omitted axes use the default grid.",
    config, dataFrom,
    cases: [
      grid({ metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" }),
      grid({ metric: "max_drawdown", operator: "gte", threshold: -10, perturbationScope: "all" }, {
        x: { axis: "slippage", values: [1, 5, 20] },
        y: { axis: "window", values: [-30, 0, 60, 170] },
      }),
    ],
  });
}

// ---------- Perturbation field + verdict ----------
const fieldConfig: RunConfig = { strategy: "moving-average-20", start: "2025-03-03", end: "2025-09-30", universe: ["SPY", "QQQ", "IWM"], fee: 0.0005, slippage: 0.01 };
const fieldRule: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };
const perturbations = [...standardSetV1(), ...extendedSet(fieldConfig.universe, fieldConfig.start).map((p) => p.id === "tail-default" ? { ...p, edits: p.edits.map((e) => ({ ...e, seeds: 8 })) } : p)];
const fieldData = syntheticData(fieldConfig.universe, "2024-12-01", "2025-11-30");
const field = runField({ config: fieldConfig, series: fieldData.series, perturbations, rule: fieldRule, runStartedAt: "2026-01-01T00:00:00.000Z" });
write("field.json", {
  description: "A perturbation field across cost, timing, window, universe, tail, scenario and regime categories, with verdict. Data: CSP-v1 2024-12-01..2025-11-30.",
  config: fieldConfig, rule: fieldRule, dataFrom: "2024-12-01", dataTo: "2025-11-30", perturbations,
  runs: [field.baseline, ...field.perturbations].map(({ path, ...run }) => run),
  benchmark: (({ path, ...run }) => run)(field.benchmark!),
  verdict: field.verdict,
});

{
  const epsilonData = syntheticData(["SPY", "QQQ"], "2023-10-01", "2026-06-30");
  const rule: FalsificationRule = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" };
  const epsilonConfigs: RunConfig[] = [
    { strategy: "momentum-2pct", start: "2024-03-01", end: "2024-09-30", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 },
    { strategy: "moving-average-20", start: "2024-03-01", end: "2024-09-30", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 },
    { strategy: "buy-and-hold", start: "2025-01-02", end: "2025-12-31", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 },
    { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-09-30", universe: ["SPY"], fee: 0, slippage: 0.01 },
    { strategy: "buy-and-hold", start: "2024-03-01", end: "2024-03-15", universe: ["SPY", "QQQ"], fee: 0.0005, slippage: 0.01 },
  ];
  write("epsilon.json", {
    description: "Breaking-distance ε* profiles across all five assumption axes on CSP-v1 data 2023-10-01..2026-06-30.",
    dataFrom: "2023-10-01",
    dataTo: "2026-06-30",
    rule,
    cases: epsilonConfigs.map((config) => ({
      config,
      profile: epsilonProfile(config, epsilonData.series, rule),
    })),
  });
}

// Include enough data that even an unchecked out-of-range window could run.
const config: RunConfig = { ...fieldConfig, strategy: "buy-and-hold", universe: ["SPY"], end: "2025-04-11" };
const dataFrom = "2023-02-01", dataTo = "2027-12-31";
const runStartedAt = "2026-01-01T00:00:00.000Z";
const tail = { category: "tail", model: "jump", probability: 0.1, seeds: 2, quantile: 0.1 } as const;
const event = { code: "ALL", start: "2025-03-05", days: 10, impactPct: -10 };
const custom = { category: "custom", label: "Higher fee", rationale: "Test higher fees", overrides: { fee: 0.001 } } as const;
const early = "2025-12-31T00:00:00Z";
const edits: Record<string, Edit> = {
  "window-low": { category: "window", shiftDays: -731 },
  "window-high": { category: "window", shiftDays: 1000 },
  "window-fraction": { category: "window", shiftDays: 1.5 },
  "tail-model": { ...tail, model: "unknown" as TailModel },
  "probability-low": { ...tail, probability: -0.01 },
  "probability-high": { ...tail, probability: 0.9 },
  "seeds-low": { ...tail, seeds: 0 },
  "seeds-high": { ...tail, seeds: 1001 },
  "seeds-fraction": { ...tail, seeds: 1.5 },
  "quantile-low": { ...tail, quantile: -0.01 },
  "quantile-high": { ...tail, quantile: 1.01 },
  "event-code": { category: "scenario", events: [{ ...event, code: "spy" }] },
  "event-code-length": { category: "scenario", events: [{ ...event, code: "ABCDEFGHIJK" }] },
  "event-start": { category: "scenario", events: [{ ...event, start: "2025-02-29" }] },
  "days-low": { category: "scenario", events: [{ ...event, days: 0 }] },
  "days-high": { category: "scenario", events: [{ ...event, days: 366 }] },
  "days-fraction": { category: "scenario", events: [{ ...event, days: 1.5 }] },
  "impact-low": { category: "scenario", events: [{ ...event, impactPct: -95 }] },
  "impact-high": { category: "scenario", events: [{ ...event, impactPct: 500 }] },
  "regime-template": { category: "regime", template: "unknown" as RegimeTemplate },
  "regime-anchor": { category: "regime", template: "GFC-2008", anchor: "2025-W01-1" },
  "label-blank": registerCustom({ ...custom, label: " " }, early),
  "label-long": registerCustom({ ...custom, label: "𝛆".repeat(41) }, early),
  "rationale-blank": registerCustom({ ...custom, rationale: "\t" }, early),
  "rationale-long": registerCustom({ ...custom, rationale: "x".repeat(501) }, early),
  "custom-event": registerCustom({ ...custom, events: [event, { ...event, impactPct: -99 }] }, early),
  "registered-early": registerCustom(custom, "2026-01-01T01:00:00+02:00"),
  "registered-at-start": registerCustom(custom, runStartedAt),
  "registered-late": registerCustom(custom, "2025-12-31T23:00:00-05:00"),
  "invalid-timestamp": registerCustom(custom, "not-a-date"),
  "wrong-hash": { ...registerCustom(custom, early), label: "Changed fee" },
};
const checks = Object.entries(edits).map(([id, edit]) => ({ id, label: id, edits: [edit] }));
const validation = runField({ config, series: syntheticData(config.universe, dataFrom, dataTo).series, perturbations: checks, rule: fieldRule, runStartedAt });
write("perturbations.json", {
  description: "Edit limits and custom registration on CSP-v1 data. Only run statuses, not error messages, must match.",
  config, rule: fieldRule, dataFrom, dataTo, runStartedAt, perturbations: checks,
  statuses: Object.fromEntries(validation.perturbations.map(({ id, status }) => [id, status])),
});

writeFileSync(new URL("../stdlib.json", out), JSON.stringify({ description: "EPSILON strategy standard library (generated from packages/core/src/stdlib.ts).", strategies: STDLIB }, null, 1) + "\n");
console.log("vectors written");
