import assert from "node:assert/strict";
import { test } from "node:test";
import { EngineError, runEngine } from "../src/engine.ts";
import type { RunConfig, Series } from "../src/types.ts";
import { barsFrom } from "./helpers.ts";

const series: Series = { A: barsFrom("2024-01-01", Array(100).fill(0.001)) };
const config: RunConfig = {
  strategy: "buy-and-hold",
  start: "2024-02-01",
  end: "2024-05-31",
  universe: ["A"],
  fee: 0.001,
  slippage: 0.01,
};

test("engine rejects negative or non-finite costs and capital and duplicate symbols", () => {
  const invalid: Array<[string, Partial<RunConfig>]> = [
    ["fee", { fee: -0.001 }],
    ["fee", { fee: Number.NaN }],
    ["fee", { fee: Number.POSITIVE_INFINITY }],
    ["slippage", { slippage: -0.01 }],
    ["slippage", { slippage: Number.NaN }],
    ["slippage", { slippage: Number.POSITIVE_INFINITY }],
    ["minFee", { minFee: -1 }],
    ["minFee", { minFee: Number.NaN }],
    ["minFee", { minFee: Number.POSITIVE_INFINITY }],
    ["capital", { capital: -1 }],
    ["capital", { capital: Number.NaN }],
    ["capital", { capital: Number.POSITIVE_INFINITY }],
    ["capital", { minFee: 1, capital: 0 }],
    ["universe", { universe: ["A", "A"] }],
  ];

  for (const [field, overrides] of invalid) {
    assert.throws(
      () => runEngine({ ...config, ...overrides }, series),
      (error: unknown) => error instanceof EngineError && error.message.includes(field),
      `expected ${field} validation for ${JSON.stringify(overrides)}`,
    );
  }
});

test("engine keeps valid defaults equivalent to explicit defaults", () => {
  assert.deepEqual(
    runEngine({ ...config, minFee: 0, capital: 100_000 }, series),
    runEngine(config, series),
  );
});
