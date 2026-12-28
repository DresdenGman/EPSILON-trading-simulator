import assert from "node:assert/strict";
import { test } from "node:test";
import { compileStrategy, decide, DslError, evaluate, parse, parameters, tryEvaluate } from "../src/dsl.ts";
import { STDLIB, findStrategy, V2_STRATEGY_IDS } from "../src/stdlib.ts";

const bars = { open: [1, 2, 3, 4, 5], high: [1, 2, 3, 4, 5], low: [1, 2, 3, 4, 5], close: [10, 11, 12, 13, 14], volume: [5, 5, 5, 5, 5] };

test("expressions evaluate with past-only indexing", () => {
  const ctx = { bars, anchor: 4, params: { k: 2 } };
  assert.equal(evaluate(parse("close"), ctx), 13);
  assert.equal(evaluate(parse("close[-1]"), ctx), 13);
  assert.equal(evaluate(parse("close[-k]"), ctx), 12);
  assert.equal(evaluate(parse("sma(close, 2)"), ctx), 12.5);
  assert.equal(evaluate(parse("highest(close, 3) - lowest(close, 3)"), ctx), 2);
  assert.equal(evaluate(parse("ret(2)"), ctx), 13 / 11 - 1);
  assert.equal(evaluate(parse("1 + 2 * 3 > 6 and not 0"), ctx), 1);
  assert.equal(evaluate(parse("max(abs(-3), min(1, 2))"), ctx), 3);
  assert.ok(Math.abs(evaluate(parse("stdev(close, 3)"), ctx) - 1) < 1e-12);
});

test("insufficient history is warm-up, not an error", () => {
  assert.equal(tryEvaluate(parse("sma(close, 10)"), { bars, anchor: 4, params: {} }), null);
  assert.equal(tryEvaluate(parse("close[-5]"), { bars, anchor: 4, params: {} }), null);
});

test("look-ahead and malformed programs are rejected", () => {
  assert.throws(() => evaluate(parse("close[0]"), { bars, anchor: 4, params: {} }), /past bars only/);
  assert.throws(() => evaluate(parse("close[1]"), { bars, anchor: 4, params: {} }), /past bars only/);
  for (const bad of ["close >", "sma(close)", "foo(1)", "(1", "1 $ 2", "x".repeat(700)]) assert.throws(() => parse(bad), DslError, bad);
  assert.deepEqual([...parameters(parse("close[-lookback] > threshold"))].sort(), ["lookback", "threshold"]);
});

test("strategy specs are validated", () => {
  assert.throws(() => compileStrategy({ id: "Bad Id", name: "x", signal: "1" }), /id/);
  assert.throws(() => compileStrategy({ id: "a", name: "x" }), /signal/);
  assert.throws(() => compileStrategy({ id: "a", name: "x", signal: "1", entry: "1", exit: "0" }), /signal/);
  assert.throws(() => compileStrategy({ id: "a", name: "x", signal: "close > p" }), /undeclared/);
  assert.throws(() => compileStrategy({ id: "a", name: "x", signal: "1", weight: 2 }), /weight/);
  const ma = findStrategy("moving-average-20")!;
  assert.throws(() => compileStrategy(ma, { lookback: 2.5 }), /integer/);
  assert.throws(() => compileStrategy(ma, { nope: 1 }), /Unknown parameter/);
  assert.equal(compileStrategy(ma, { lookback: 30 }).params.lookback, 30);
});

test("strategy parameter defaults and axis values obey the declared constraints", () => {
  const spec = (param: { default: number; axis?: number[]; min?: number; max?: number; integer?: boolean }) => ({
    id: "bounded-parameter",
    name: "Bounded parameter",
    signal: "lookback",
    params: { lookback: param },
  });

  assert.throws(() => compileStrategy(spec({ default: 1, min: 2 })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 4, max: 3 })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 2.5, integer: true })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 2, axis: [1], min: 2 })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 2, axis: [4], max: 3 })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 2, axis: [2.5], integer: true })), /Parameter "lookback"/);
  assert.throws(() => compileStrategy(spec({ default: 2, axis: [Number.NaN] })), /Parameter "lookback"/);

  assert.doesNotThrow(() => compileStrategy(spec({ default: 2, axis: [2, 3], min: 2, max: 3, integer: true })));
});

test("entry/exit keeps state (hysteresis)", () => {
  const strategy = compileStrategy({ id: "h", name: "h", entry: "close[-1] > 12", exit: "close[-1] < 11", weight: 0.5 });
  const arrays = { ...bars, close: [10, 13, 11.5, 10.5, 12.5] };
  let long = false;
  const exposures = [1, 2, 3, 4].map((index) => { const d = decide(strategy, arrays, index, 0, long); long = d.long; return d.exposure; });
  assert.deepEqual(exposures, [0, 0.5, 0.5, 0]);
});

test("every stdlib strategy compiles and v2 labels map to ids", () => {
  for (const spec of STDLIB) compileStrategy(spec);
  for (const id of Object.values(V2_STRATEGY_IDS)) assert.ok(findStrategy(id), id);
  assert.equal(new Set(STDLIB.map((spec) => spec.id)).size, STDLIB.length);
});
