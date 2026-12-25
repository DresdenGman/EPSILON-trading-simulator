import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { generateSigningKey, publicKeyFingerprint, quickstart, signEvidence, type EvidenceV3 } from "../src/index.ts";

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

test("run --csv reports skipped rows when rows have missing close markers", () => {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-csv-cli-"));
  try {
    const csvRows = ["date,close"];
    const start = new Date("2024-01-02T00:00:00Z");
    for (let i = 0; i < 160; i += 1) {
      const d = new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
      csvRows.push(i === 10 || i === 20 ? `${d},` : `${d},"${(1000 + i).toLocaleString("en-US")}.50"`);
    }
    const csvPath = join(dir, "SPY.csv");
    const claimPath = join(dir, "claim.json");
    writeFileSync(csvPath, csvRows.join("\n"));
    writeFileSync(
      claimPath,
      JSON.stringify({
        claim: "Test CSV skipped rows notice",
        rule: { metric: "net_return", operator: "gt", threshold: -100, perturbationScope: "all" },
        config: {
          strategy: "moving-average-20",
          universe: ["SPY"],
          start: "2024-03-01",
          end: "2024-06-01",
          fee: 0.001,
          slippage: 0.0005,
        },
        epsilon: false,
        nullTwin: false,
      }),
    );
    const result = runCli("run", claimPath, "--csv", csvPath);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /skipped 2 CSV rows/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
