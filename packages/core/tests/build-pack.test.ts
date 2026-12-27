import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { openDataPack, type DataPack, type DataPackManifest } from "../src/index.ts";

const SCRIPT = resolve(import.meta.dirname, "../../../tools/build-pack.ts");
const AAA = resolve(import.meta.dirname, "fixtures/aaa.csv");
const BBB = resolve(import.meta.dirname, "fixtures/bbb.csv");

function baseManifest(overrides: Partial<Omit<DataPackManifest, "sha256">> = {}): Omit<DataPackManifest, "sha256"> {
  return {
    dataset_id: "fixture-pack", name: "Fixture Pack", source: "Synthetic test fixtures",
    license: "CC0-1.0", license_url: "https://creativecommons.org/publicdomain/zero/1.0/",
    provenance: "Made-up prices for unit tests only.", coverage_start: "2025-01-02", coverage_end: "2025-01-08",
    universe_definition: "AAA and BBB", adjustment_policy: "unadjusted",
    limitations: ["Not real market data."], approved_for_public_use: true, ...overrides,
  };
}

function withTemp(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-build-pack-"));
  try { fn(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}

function runBuild(manifestPath: string, outPath: string, ...csvArgs: string[]) {
  return spawnSync(process.execPath, [SCRIPT, "--manifest", manifestPath, "--out", outPath, ...csvArgs], { encoding: "utf8" });
}

test("builds a valid pack deterministically regardless of arg order, BOM, or CRLF", () => {
  withTemp((dir) => {
    const manifest = join(dir, "manifest.json");
    const bomAaa = join(dir, "bom-aaa.csv");
    const [out1, out2, outSwapped, outBom] = ["a.json", "b.json", "swapped.json", "bom.json"].map((name) => join(dir, name));
    writeFileSync(manifest, JSON.stringify(baseManifest()));
    writeFileSync(bomAaa, "\uFEFF" + readFileSync(AAA, "utf8").replace(/\r?\n/g, "\r\n"));

    const runs = [
      runBuild(manifest, out1, `AAA=${AAA}`, `BBB=${BBB}`),
      runBuild(manifest, out2, `AAA=${AAA}`, `BBB=${BBB}`),
      runBuild(manifest, outSwapped, `BBB=${BBB}`, `AAA=${AAA}`),
      runBuild(manifest, outBom, `AAA=${bomAaa}`, `BBB=${BBB}`),
    ];
    for (const r of runs) { assert.equal(r.status, 0, r.stderr); assert.equal(r.stderr, ""); }

    const bytes = readFileSync(out1);
    for (const out of [out2, outSwapped, outBom]) assert.deepEqual(readFileSync(out), bytes);
    assert.equal(bytes.at(-1), 0x0a);

    const pack = JSON.parse(bytes.toString("utf8")) as DataPack;
    assert.deepEqual(Object.keys(pack.series), ["AAA", "BBB"]);
    const opened = openDataPack(pack);
    assert.deepEqual(opened.provenance.symbols, ["AAA", "BBB"]);
    assert.equal(opened.series.AAA.length, 5);
    assert.equal(opened.series.BBB.length, 5);
    assert.equal(opened.provenance.adjusted, false);
  });
});

test("openDataPack rejects a pack with a changed close due to hash mismatch", () => {
  withTemp((dir) => {
    const manifest = join(dir, "manifest.json");
    const out = join(dir, "pack.json");
    writeFileSync(manifest, JSON.stringify(baseManifest()));
    assert.equal(runBuild(manifest, out, `AAA=${AAA}`, `BBB=${BBB}`).status, 0);
    const pack = JSON.parse(readFileSync(out, "utf8")) as DataPack;
    const changed = pack.series.AAA.map(([date, close], index): [string, number] => [date, index === 0 ? close + 1 : close]);
    assert.throws(() => openDataPack({ ...pack, series: { ...pack.series, AAA: changed } }), /hash mismatch/i);
  });
});

test("rejects duplicate dates, zero closes, wrong headers, empty files, and malformed rows", () => {
  withTemp((dir) => {
    const manifest = join(dir, "manifest.json");
    writeFileSync(manifest, JSON.stringify(baseManifest()));
    const cases: Array<[string, string, RegExp]> = [
      ["dup.csv", "date,close\n2025-01-02,10\n2025-01-02,11\n", /AAA.*2025-01-02/],
      ["zero.csv", "date,close\n2025-01-02,10\n2025-01-03,0\n", /AAA.*2025-01-03/],
      ["bad-header.csv", "day,price\n2025-01-02,10\n", /bad-header\.csv.*line 1/],
      ["empty.csv", "\uFEFF\r\n  \r\n", /empty\.csv.*line 1/],
      ["bad-row.csv", "date,close\n2025-01-02,10\n2025-01-03,abc\n", /bad-row\.csv.*line 3/],
    ];
    for (const [name, content, pattern] of cases) {
      const csv = join(dir, name);
      const out = join(dir, `${name}.out.json`);
      writeFileSync(csv, content);
      const result = runBuild(manifest, out, `AAA=${csv}`);
      assert.equal(result.status, 1, name);
      assert.match(result.stderr, /^error: [^\n]+\n$/);
      assert.match(result.stderr, pattern);
      assert.equal(existsSync(out), false);
    }
  });
});

test("writes pack with warning when approved_for_public_use is false, yet refuses invalid license", () => {
  withTemp((dir) => {
    const [unapproved, badLicense, out, badOut] = ["unapproved.json", "bad-license.json", "pack.json", "bad-pack.json"].map((name) => join(dir, name));
    writeFileSync(unapproved, JSON.stringify(baseManifest({ approved_for_public_use: false })));
    writeFileSync(badLicense, JSON.stringify(baseManifest({ approved_for_public_use: false, license: "UNAPPROVED" })));

    const ok = runBuild(unapproved, out, `AAA=${AAA}`, `BBB=${BBB}`);
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stderr, /warning:.*approved_for_public_use/i);
    const pack = JSON.parse(readFileSync(out, "utf8")) as DataPack;
    assert.equal(pack.manifest.approved_for_public_use, false);
    assert.throws(() => openDataPack(pack), /not approved/i);

    const refused = runBuild(badLicense, badOut, `AAA=${AAA}`);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /^error: [^\n]+\n$/);
    assert.match(refused.stderr, /license/i);
    assert.equal(existsSync(badOut), false);
  });
});
