import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { generateSigningKey, investigate, publicKeyFingerprint, quickstart, signEvidence, type EvidenceV3 } from "../src/index.ts";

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

const unsigned = quickstart();
const signed = await signEvidence(unsigned, await generateSigningKey(), "alice", "2026-12-01T00:00:00.000Z");
const valid = signed.signatures![0];
const HASHES_OK = "OK  epsilon.evidence.v3 evidenceId and artifactHash match";

function shortKey(publicKey: string) {
  const fingerprint = publicKeyFingerprint(publicKey);
  return `${fingerprint.slice(0, 4)}…${fingerprint.slice(-4)}`;
}

function verifyArtifact(artifact: EvidenceV3) {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-verify-"));
  try {
    const file = join(dir, "artifact.json");
    writeFileSync(file, JSON.stringify(artifact));
    const { status, stdout, stderr } = runCli("verify", file);
    return { status, stderr, lines: stdout.trimEnd().split("\n") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("verify leaves unsigned artifacts unchanged", () => {
  assert.deepEqual(verifyArtifact(unsigned), { status: 0, stderr: "", lines: [HASHES_OK] });
});

test("verify reports a valid signature with its key, signer and date", () => {
  assert.deepEqual(verifyArtifact(signed), {
    status: 0,
    stderr: "",
    lines: [HASHES_OK, `OK  signature 1/1 · Ed25519 · key ${shortKey(valid.publicKey)} · signer "alice" · signed 2026-12-01`],
  });
});

test("verify fails on a signature from another artifact even when the hashes match", async () => {
  const other = await signEvidence({ ...unsigned, artifactHash: "0".repeat(64) }, await generateSigningKey());
  const foreign = other.signatures![0];
  const result = verifyArtifact({ ...signed, signatures: [valid, foreign] });
  assert.equal(result.status, 1);
  assert.equal(result.lines[0], HASHES_OK);
  assert.match(result.lines[1], /^OK {2}signature 1\/2 /);
  assert.equal(result.lines[2], `FAIL  signature 2/2 · Ed25519 · key ${shortKey(foreign.publicKey)} · does not match this artifactHash`);
});

test("verify fails on a corrupted signature and still checks the ones after it", () => {
  const corrupted = { ...valid, signature: valid.signature.replace(/^./, (char) => (char === "A" ? "B" : "A")) };
  const result = verifyArtifact({ ...signed, signatures: [corrupted, valid] });
  assert.equal(result.status, 1);
  assert.match(result.lines[1], /^FAIL {2}signature 1\/2 .* does not match this artifactHash$/);
  assert.match(result.lines[2], /^OK {2}signature 2\/2 /);
});

test("verify reports an unreadable public key as a failed signature", () => {
  const result = verifyArtifact({ ...signed, signatures: [{ ...valid, publicKey: "%" }] });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, "");
  assert.equal(result.lines[1], "FAIL  signature 1/1 · Ed25519 · key unreadable · does not match this artifactHash");
});

test("verify escapes control characters in the unsigned signer and date fields", () => {
  const result = verifyArtifact({ ...signed, signatures: [{ ...valid, signer: "a\u001b[2K\nOK", signedAt: "\u001b[2K\nOK" }] });
  assert.equal(result.lines.length, 2);
  assert.doesNotMatch(result.lines[1], /\u001b/);
});

test("verify omits the signer and date when they are missing", () => {
  const { signer: _signer, signedAt: _signedAt, ...bare } = valid;
  const result = verifyArtifact({ ...signed, signatures: [bare as typeof valid] });
  assert.equal(result.status, 0);
  assert.equal(result.lines[1], `OK  signature 1/1 · Ed25519 · key ${shortKey(valid.publicKey)}`);
});

function runClaim(claim: Record<string, unknown>, ...extraArgs: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-claim-"));
  try {
    const file = join(dir, "claim.json");
    writeFileSync(file, JSON.stringify(claim));
    return runCli("run", file, ...extraArgs);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const drawdownBaseConfig = {
  strategy: "moving-average-20",
  start: "2025-01-02",
  end: "2025-12-31",
  universe: ["SPY", "QQQ"],
  slippage: 0.01,
};

test("CLI evaluates passing and failing max_drawdown claims with negative thresholds", () => {
  const passing = runClaim({
    claim: "Drawdown stays below 15%.",
    rule: { metric: "max_drawdown", operator: "gt", threshold: -15, perturbationScope: "all" },
    config: { ...drawdownBaseConfig, fee: 0.0005 },
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(passing.status, 0, passing.stderr);
  assert.match(passing.stdout, /Verdict\s+SURVIVES · 5\/5/);

  const failing = runClaim({
    claim: "Drawdown stays below 5%.",
    rule: { metric: "max_drawdown", operator: "gt", threshold: -5, perturbationScope: "all" },
    config: { ...drawdownBaseConfig, fee: 0.05 },
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(failing.status, 0, failing.stderr);
  assert.match(failing.stdout, /Verdict\s+REJECTED · 0\/5/);
});

test("CLI refuses constant max_drawdown rules and suggests the negative convention", () => {
  for (const rule of [
    { metric: "max_drawdown", operator: "lt", threshold: 5, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "lte", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gt", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gt", threshold: 15, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gte", threshold: 15, perturbationScope: "all" },
  ]) {
    const result = runClaim({
      claim: "Drawdown stays below 5%.",
      rule,
      config: { ...drawdownBaseConfig, fee: 0.05 },
      nullTwin: false,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /negative percentage/i);
    assert.equal(result.stdout, "");
  }
});

test("CLI verify still accepts already-published artifacts with legacy positive max_drawdown rules", () => {
  const legacy = investigate({
    claim: "Legacy drawdown claim.",
    rule: { metric: "max_drawdown", operator: "lt", threshold: 5, perturbationScope: "all" },
    config: { ...drawdownBaseConfig, fee: 0.05 },
    epsilon: false,
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.deepEqual(verifyArtifact(legacy), { status: 0, stderr: "", lines: [HASHES_OK] });
});
