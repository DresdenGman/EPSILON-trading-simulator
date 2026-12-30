import assert from "node:assert/strict";
import test from "node:test";
import { investigate, QUICKSTART_INPUT, TrialLedger, type EvidenceV3, type RunConfig, type Trial } from "../lib/core.ts";
import { load, recordArtifact, save, saveRun, TRIALS_KEY, type StorageLike } from "../lib/trial-ledger-storage.ts";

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

void test("a damaged entry cannot block a run or add a false trial", () => {
  const local = fakeStorage();
  const first = trial("t1");
  const last = { ...trial("t2"), sharpePerPeriod: -0.02 };
  local.setItem(TRIALS_KEY, JSON.stringify([
    null, first, {}, [], "bad", { ...first, id: 1 }, { ...first, configHash: null },
    { ...first, strategyId: false }, { ...first, at: 0 }, { ...first, sharpePerPeriod: "0" },
    { ...first, observations: -1 }, { ...first, observations: 1.5 }, last,
  ]));
  const next = providerRun(local, serverArtifact());
  assert.deepEqual(next.slice(0, 2), [first, last]);
  assert.equal(next.length, 3);
  assert.deepEqual(load(local), next);
});

void test("session migration stores only valid trials, in order", () => {
  const local = fakeStorage();
  const session = fakeStorage();
  const entries = [trial("t1"), { ...trial("t2"), sharpePerPeriod: 0 }];
  // JSON.parse accepts an exponent that overflows to Infinity.
  const mixed = [null, entries[0], {}, { ...trial("bad"), sharpePerPeriod: "overflow" }, entries[1]];
  session.setItem(TRIALS_KEY, JSON.stringify(mixed).replace('"overflow"', "1e400"));
  assert.deepEqual(load(local, session), entries);
  assert.deepEqual(JSON.parse(local.getItem(TRIALS_KEY) ?? "null"), entries);
  assert.equal(session.getItem(TRIALS_KEY), null);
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

const config: RunConfig = { ...QUICKSTART_INPUT.config, lag: 0 };

/** An artifact as the server route returns it: built with an empty ledger and sent as JSON. */
function serverArtifact(overrides: Partial<RunConfig> = {}): EvidenceV3 {
  return JSON.parse(JSON.stringify(investigate({ ...QUICKSTART_INPUT, config: { ...config, ...overrides }, epsilon: false, nullTwin: false }))) as EvidenceV3;
}

function providerRun(local: StorageLike, artifact: EvidenceV3): Trial[] {
  const before = load(local);
  return saveRun(local, before, recordArtifact(artifact, before));
}

void test("provider runs add one trial per distinct configuration and survive a reload", () => {
  const local = fakeStorage();
  const artifact = serverArtifact();
  const [recorded] = providerRun(local, artifact);
  assert.equal(recorded.strategyId, artifact.strategy.id);
  assert.equal(recorded.sharpePerPeriod, artifact.runs[0].sharpe / Math.sqrt(252));
  assert.equal(recorded.observations, artifact.runs[0].observations);
  assert.equal(recorded.at, artifact.generatedAt);
  assert.equal(providerRun(local, serverArtifact({ fee: 0.001 })).length, 2);
  assert.equal(providerRun(local, serverArtifact()).length, 2);
  assert.equal(load(local).length, 2);
});

void test("a local run of a configuration first tried through the provider is not a second trial", () => {
  const local = fakeStorage();
  const before = providerRun(local, serverArtifact());
  const ledger = new TrialLedger(before);
  investigate({ ...QUICKSTART_INPUT, config, epsilon: false, nullTwin: false, ledger });
  assert.deepEqual(saveRun(local, before, ledger.toJSON()), before);
});

void test("a provider run with a failed baseline adds no trial", () => {
  const artifact = serverArtifact();
  artifact.runs[0].status = "failed";
  assert.deepEqual(recordArtifact(artifact, [trial("t1")]), [trial("t1")]);
});

void test("saveRun keeps the trials another tab stored during the run", () => {
  const local = fakeStorage();
  const before = [trial("t1")];
  save(local, [...before, trial("other"), trial("t3", "same")]);
  const next = saveRun(local, before, [...before, trial("t2"), trial("t4", "same")]);
  assert.deepEqual(next.map((item) => item.id), ["t1", "other", "t3", "t2"]);
  assert.deepEqual(load(local), next);
  assert.deepEqual(saveRun(null, before, [...before, trial("t2")]), [trial("t1"), trial("t2")]);
});
