import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { generateSigningKey, investigate, publicKeyFingerprint, quickstart, signEvidence, type EvidenceV3, type FalsificationRule } from "../src/index.ts";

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

test("--fail-on=value works the same as --fail-on value", () => {
  assert.equal(runCli("run", CLAIM, "--fail-on=survives").status, 3);
  assert.equal(runCli("run", CLAIM, "--fail-on=").status, 0);
});

const usageErrors: [args: string[], message: RegExp][] = [
  [["run", CLAIM, "--failon", "survives"], /'--failon'/],
  [["run", CLAIM, "--fail-on"], /'--fail-on\b/],
  [["run", CLAIM, "--out"], /'--out\b/],
  [["run", CLAIM, "--out", "--fail-on", "rejected"], /'--out\b/],
  [["run", CLAIM, "--out="], /--out needs a file name/],
  [["run", CLAIM, "other.claim.json"], /unexpected argument "other\.claim\.json" after run/],
  [["quickstart", CLAIM], /unexpected argument .* after quickstart/],
];
for (const [args, message] of usageErrors) {
  test(`exit code 2 before anything runs: ${args.join(" ").replace(CLAIM, "claim.json")}`, () => {
    const { status, stdout, stderr } = runCli(...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, /^error: [^\n]+\n$/);
    assert.match(stderr, message);
  });
}

test("no arguments and --help print the usage line without an error", () => {
  for (const args of [[], ["--help"], ["run", CLAIM, "--help"]]) {
    const { status, stdout } = runCli(...args);
    assert.equal(status, 0);
    assert.match(stdout, /^usage: epsilon [^\n]+\n$/);
  }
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

test("verify checks every file, names it in each result, and fails if any of them fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-verify-"));
  try {
    const [good, missing, changed] = ["good.json", "missing.json", "changed.json"].map((name) => join(dir, name));
    writeFileSync(good, JSON.stringify(signed));
    writeFileSync(changed, JSON.stringify({ ...unsigned, claim: "changed" }));

    const passing = runCli("verify", good, good);
    assert.equal(passing.status, 0);

    const failing = runCli("verify", missing, changed, good);
    assert.equal(failing.status, 1);
    assert.ok(failing.stderr.startsWith(`error: ${missing} · ENOENT`));
    const lines = failing.stdout.trimEnd().split("\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[0].startsWith(`FAIL  ${changed} · `));
    assert.equal(lines[1], `OK  ${good} · epsilon.evidence.v3 evidenceId and artifactHash match`);
    assert.ok(lines[2].startsWith(`OK  ${good} · signature 1/1 · `));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function runClaim(rule: FalsificationRule, fee = 0.05) {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-drawdown-"));
  try {
    const file = join(dir, "claim.json");
    writeFileSync(file, JSON.stringify({
      claim: "Drawdown claim.",
      rule,
      config: { strategy: "moving-average-20", start: "2025-01-02", end: "2025-12-31", universe: ["SPY", "QQQ"], fee, slippage: 0.01 },
      epsilon: false,
      nullTwin: false,
      generatedAt: "2026-01-01T00:00:00.000Z",
    }));
    return runCli("run", file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("run refuses max_drawdown rules that always pass or never pass", () => {
  for (const badRule of [
    { metric: "max_drawdown", operator: "lt", threshold: 5, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "lte", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gt", threshold: 0, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gt", threshold: 15, perturbationScope: "all" },
    { metric: "max_drawdown", operator: "gte", threshold: 15, perturbationScope: "all" },
  ] as const) {
    const result = runClaim(badRule);
    assert.equal(result.status, 1, JSON.stringify(badRule));
    assert.equal(result.stdout, "");
    assert.match(result.stderr, /zero or negative/);
  }
});

test("run evaluates valid passing and failing max_drawdown claims", () => {
  const passing = runClaim({ metric: "max_drawdown", operator: "gt", threshold: -25, perturbationScope: "all" }, 0.0005);
  assert.equal(passing.status, 0, passing.stderr);
  assert.match(passing.stdout, /Verdict\s+SURVIVES/);

  const failing = runClaim({ metric: "max_drawdown", operator: "gt", threshold: -5, perturbationScope: "all" }, 0.05);
  assert.equal(failing.status, 0, failing.stderr);
  assert.match(failing.stdout, /Verdict\s+REJECTED/);
});

test("verify still accepts an already-published artifact with a legacy max_drawdown rule", () => {
  const legacy = investigate({
    claim: "Legacy positive drawdown rule.",
    rule: { metric: "max_drawdown", operator: "lt", threshold: 15, perturbationScope: "all" },
    config: unsigned.config,
    epsilon: false,
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.deepEqual(verifyArtifact(legacy), { status: 0, stderr: "", lines: [HASHES_OK] });
});
