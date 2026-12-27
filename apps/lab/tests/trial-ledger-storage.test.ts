import assert from "node:assert/strict";
import test from "node:test";
import type { Trial } from "../lib/core.ts";
import { load, save, TRIALS_KEY, type StorageLike } from "../lib/trial-ledger-storage.ts";

function fakeStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

const throwingStorage: StorageLike = {
  getItem: () => { throw new Error("blocked"); },
  setItem: () => { throw new Error("blocked"); },
  removeItem: () => { throw new Error("blocked"); },
};

const trial = (id: string, configHash = `hash-${id}`): Trial => ({
  id, configHash, strategyId: "moving-average-20", sharpePerPeriod: 0.05, observations: 250, at: "2026-01-01T00:00:00.000Z",
});

void test("save and load round-trip the trial ledger under TRIALS_KEY", () => {
  const local = fakeStorage();
  const entries = [trial("t1"), trial("t2")];
  save(local, entries);
  assert.deepEqual(JSON.parse(local.data.get(TRIALS_KEY) ?? "null"), entries);
  assert.deepEqual(load(local, fakeStorage()), entries);
});

void test("a sessionStorage ledger is adopted once and not counted twice", () => {
  const local = fakeStorage();
  const session = fakeStorage();
  const entry = trial("t1");
  session.setItem(TRIALS_KEY, JSON.stringify([entry]));
  assert.deepEqual(load(local, session), [entry]);
  assert.deepEqual(JSON.parse(local.data.get(TRIALS_KEY) ?? "null"), [entry]);
  assert.equal(session.getItem(TRIALS_KEY), null);
  assert.deepEqual(load(local, session), [entry]);
});

void test("an existing localStorage ledger wins over a sessionStorage one", () => {
  const local = fakeStorage();
  const session = fakeStorage();
  const localEntry = trial("t1", "local");
  save(local, [localEntry]);
  session.setItem(TRIALS_KEY, JSON.stringify([trial("t2", "session")]));
  assert.deepEqual(load(local, session), [localEntry]);
});

void test("corrupt JSON and non-array JSON give an empty ledger", () => {
  for (const bad of ["{not json", JSON.stringify({ trials: [trial("t1")] })]) {
    const local = fakeStorage();
    local.setItem(TRIALS_KEY, bad);
    assert.deepEqual(load(local, fakeStorage()), []);
    const emptyLocal = fakeStorage();
    const session = fakeStorage();
    session.setItem(TRIALS_KEY, bad);
    assert.deepEqual(load(emptyLocal, session), []);
    assert.equal(emptyLocal.getItem(TRIALS_KEY), null);
  }
});

void test("a throwing storage gives an empty ledger and does not throw on save", () => {
  assert.deepEqual(load(throwingStorage, fakeStorage()), []);
  assert.deepEqual(load(fakeStorage(), throwingStorage), []);
  assert.doesNotThrow(() => save(throwingStorage, [trial("t1")]));
  const session = fakeStorage();
  const entry = trial("t1");
  session.setItem(TRIALS_KEY, JSON.stringify([entry]));
  const readOnlyLocal: StorageLike = { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => undefined };
  assert.deepEqual(load(readOnlyLocal, session), [entry]);
  assert.equal(session.getItem(TRIALS_KEY), JSON.stringify([entry]));
});
