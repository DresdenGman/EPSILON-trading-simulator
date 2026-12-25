import assert from "node:assert/strict";
import test from "node:test";
import { parseNumberField, THRESHOLD_RANGE } from "../lib/number-field.ts";

const FEE = { min: 0, max: 0.05 };
const LAG = { min: 0, max: 10, integer: true };

void test("an empty field is an error, not 0", () => {
  assert.deepEqual(parseNumberField("Fee rate", "", FEE), { value: Number.NaN, error: "Fee rate is empty." });
  assert.deepEqual(parseNumberField("Fee rate", "   ", FEE), { value: Number.NaN, error: "Fee rate is empty." });
});

void test("a lone minus sign or decimal point is not a number yet, not 0", () => {
  assert.deepEqual(parseNumberField("Threshold", "-", THRESHOLD_RANGE), { value: Number.NaN, error: "Threshold is not a number." });
  assert.deepEqual(parseNumberField("Threshold", ".", THRESHOLD_RANGE), { value: Number.NaN, error: "Threshold is not a number." });
  assert.deepEqual(parseNumberField("Threshold", "-.", THRESHOLD_RANGE), { value: Number.NaN, error: "Threshold is not a number." });
});

void test("a leading minus sign or decimal point keeps its meaning", () => {
  assert.deepEqual(parseNumberField("Threshold", "-5", THRESHOLD_RANGE), { value: -5, error: null });
  assert.deepEqual(parseNumberField("Threshold", ".5", THRESHOLD_RANGE), { value: 0.5, error: null });
  assert.deepEqual(parseNumberField("Slip / share", ".02", { min: 0, max: 10 }), { value: 0.02, error: null });
  assert.deepEqual(parseNumberField("Fee rate", ".001", FEE), { value: 0.001, error: null });
  assert.deepEqual(parseNumberField("Threshold", "-0.25", THRESHOLD_RANGE), { value: -0.25, error: null });
});

void test("values the lab writes back into a field parse again", () => {
  for (const value of [0, 0.0005, 0.01, 20, -12.5, 1e-7]) assert.deepEqual(parseNumberField("Fee rate", String(value)), { value, error: null });
});

void test("text that Number() would accept but a person would not type is refused", () => {
  for (const text of ["abc", "1,5", "0x10", "Infinity", "5-", "1.2.3"]) assert.deepEqual(parseNumberField("Fee rate", text, FEE), { value: Number.NaN, error: "Fee rate is not a number." });
});

void test("values outside the field's range are refused", () => {
  assert.deepEqual(parseNumberField("Fee rate", "1", FEE), { value: Number.NaN, error: "Fee rate must be between 0 and 0.05." });
  assert.deepEqual(parseNumberField("Fee rate", "-0.001", FEE), { value: Number.NaN, error: "Fee rate must be between 0 and 0.05." });
  assert.deepEqual(parseNumberField("Threshold", "-1001", THRESHOLD_RANGE), { value: Number.NaN, error: "Threshold must be between -1000 and 1000." });
  assert.deepEqual(parseNumberField("lookback", "1", { min: 2 }), { value: Number.NaN, error: "lookback must be at least 2." });
  assert.deepEqual(parseNumberField("weight", "2", { max: 1 }), { value: Number.NaN, error: "weight must be at most 1." });
  assert.deepEqual(parseNumberField("Fee rate", "0.05", FEE), { value: 0.05, error: null });
});

void test("integer fields refuse fractions", () => {
  assert.deepEqual(parseNumberField("Signal lag (bars)", "1.5", LAG), { value: Number.NaN, error: "Signal lag (bars) must be a whole number." });
  assert.deepEqual(parseNumberField("Signal lag (bars)", "11", LAG), { value: Number.NaN, error: "Signal lag (bars) must be between 0 and 10." });
  assert.deepEqual(parseNumberField("Signal lag (bars)", "3", LAG), { value: 3, error: null });
});
