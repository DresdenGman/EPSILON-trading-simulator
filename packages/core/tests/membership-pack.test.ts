import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { membersAsOf, openDataPack, parseMembershipCsv, type DataPack } from "../src/index.ts";

const PACKS_DIR = resolve(import.meta.dirname, "../../../cases/packs");
const pack = JSON.parse(readFileSync(resolve(PACKS_DIR, "synthetic-membership-001.json"), "utf8")) as DataPack;
const events = parseMembershipCsv(readFileSync(resolve(PACKS_DIR, "synthetic-membership-001.membership.csv"), "utf8"));

test("membership fixture resolves around the entry and exit dates", () => {
  const expected: Array<[string, string[]]> = [
    ["2025-01-31", []],
    ["2025-02-03", ["SYNC", "SYND"]],
    ["2025-02-05", ["SYNC", "SYND"]],
    ["2025-02-06", ["SYNC"]],
    ["2025-02-10", ["SYNC"]],
    ["2025-02-11", ["SYNC", "SYNE"]],
    ["2025-02-14", ["SYNC", "SYNE"]],
  ];
  for (const [date, members] of expected) {
    assert.deepEqual(membersAsOf(events, date), members, date);
  }
});

test("membership fixture pack opens and covers every symbol in the membership file", () => {
  const { series } = openDataPack(pack);
  assert.deepEqual(Object.keys(series).sort(), ["SYNC", "SYND", "SYNE"]);
  assert.deepEqual([...new Set(events.map((event) => event.symbol))].sort(), ["SYNC", "SYND", "SYNE"]);
});

test("delisted symbol's prices stop at its exit date and no delisting return is claimed", () => {
  const { series } = openDataPack(pack);
  const exit = events.find((event) => event.action === "out");
  assert.equal(exit?.symbol, "SYND");
  assert.equal(series.SYND.at(-1)?.date, exit?.date);
  assert.equal(series.SYNC.at(-1)?.date, pack.manifest.coverage_end);
  assert.ok(pack.manifest.limitations.some((note) => note.includes("No delisting return is modelled")));
});
