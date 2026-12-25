import assert from "node:assert/strict";
import test from "node:test";
import { quickstart, standardSetV1 } from "../lib/core.ts";
import { fieldNote } from "../lib/field-note.ts";

const run = (id: string, label: string) => ({ id, label }) as never;
const baseline = run("baseline", "Baseline");
const standard = standardSetV1().map((item) => run(item.id, item.label));

void test("the quickstart's field needs no note", () => {
  assert.equal(fieldNote(quickstart()), null);
});

void test("added perturbations are named", () => {
  const note = fieldNote({ runs: [baseline, ...standard, run("lag-1", "Signal lag +1 bar"), run("regime-covid", "COVID-2020 shock template")] });
  assert.match(note ?? "", /adds 2 perturbations \(Signal lag \+1 bar, COVID-2020 shock template\)\./);
});

void test("left-out standard perturbations are counted", () => {
  const note = fieldNote({ runs: [baseline, ...standard.slice(2)] });
  assert.match(note ?? "", /this field leaves out 2\./);
});
