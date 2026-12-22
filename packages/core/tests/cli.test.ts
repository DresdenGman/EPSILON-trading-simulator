import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";

const CLI = resolve(import.meta.dirname, "../bin/epsilon.ts");
const CLAIM = resolve(import.meta.dirname, "../../action/examples/ma20-synthetic.claim.json");

function runCli(...args: string[]) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

test("--fail-on accepts a valid verdict list (case-insensitive)", () => {
  const result = runCli("run", CLAIM, "--fail-on", "survives,fragile,REJECTED,inconclusive");
  assert.equal(result.status, 3);
  assert.match(result.stderr, /verdict \w+ is listed in --fail-on/);
});

test("--fail-on accepts an empty value without failing on a verdict", () => {
  const result = runCli("run", CLAIM, "--fail-on", "");
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
});

test("--fail-on rejects unknown verdict names with exit code 2 before running the claim", () => {
  const result = runCli("run", "nonexistent-claim.json", "--fail-on", "rejectd");
  assert.equal(result.status, 2);
  assert.equal(
    result.stderr.trim(),
    'error: unknown verdict "rejectd" in --fail-on (expected survives, fragile, rejected, inconclusive)',
  );
  assert.equal(result.stdout, "");
});
