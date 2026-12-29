import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import type { DataPack } from "../src/index.ts";

const SCRIPT = resolve(import.meta.dirname, "../../../cases/check-packs.ts");
const PACKS_DIR = resolve(import.meta.dirname, "../../../cases/packs");
const FIXTURE_FILE = "synthetic-fixture-001.json";

function runCheck(dir?: string) {
  const args = [...process.execArgv, SCRIPT, ...(dir ? [dir] : [])];
  return spawnSync(process.execPath, args, { encoding: "utf8" });
}

test("committed data packs pass verification", () => {
  const result = runCheck();
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, new RegExp(`PASS ${FIXTURE_FILE}`));
  assert.match(result.stdout, /PASS synthetic-membership-001\.json/);
  assert.match(result.stdout, /Verified 2 data pack\(s\)/);
});

test("check fails with file name and hash mismatch when one close value is edited", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "epsilon-pack-check-"));
  try {
    const pack = JSON.parse(readFileSync(join(PACKS_DIR, FIXTURE_FILE), "utf8")) as DataPack;
    const tampered: DataPack = {
      ...pack,
      series: {
        ...pack.series,
        SYNA: pack.series.SYNA.map(([date, close], index) =>
          index === 0 ? [date, close + 1] : [date, close],
        ),
      },
    };
    writeFileSync(join(tempDir, FIXTURE_FILE), JSON.stringify(tampered, null, 2) + "\n");

    const result = runCheck(tempDir);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, new RegExp(`FAIL ${FIXTURE_FILE}`));
    assert.match(result.stderr, /hash mismatch/i);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test("empty packs directory passes with a printed note", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "epsilon-pack-empty-"));
  try {
    const result = runCheck(tempDir);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /No data pack \(\*\.json\) files found/i);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});
