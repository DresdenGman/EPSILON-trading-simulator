import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { cspHistory, generateSigningKey, investigate, publicKeyFingerprint, quickstart, signEvidence, syntheticData, type EvidenceV3, type FalsificationRule } from "../src/index.ts";

const CLI = resolve(import.meta.dirname, "../bin/epsilon.ts");
const CLAIM = resolve(import.meta.dirname, "../../action/examples/ma20-synthetic.claim.json");

function runCli(...args: string[]) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8" });
}

const example = JSON.parse(readFileSync(CLAIM, "utf8"));
function windowClaim(start: string, end: string) {
  return { ...example, config: { ...example.config, start, end } };
}

for (const [problem, input, message] of [
  ["null input", null, "claim file must be a JSON object."],
  ["missing config", { ...example, config: undefined }, "claim file needs a `config` object."],
  ["missing claim", { ...example, claim: undefined }, "claim file needs a non-empty `claim` string."],
  ["array config", { ...example, config: [] }, "claim file needs a `config` object."],
  ["blank claim", { ...example, claim: "  " }, "claim file needs a non-empty `claim` string."],
  ["partly early synthetic window", windowClaim("2019-12-31", "2020-06-30"), "Synthetic claims must start on or after 2020-01-01."],
  ["fully early synthetic window", windowClaim("2018-01-01", "2018-03-31"), "Synthetic claims must start on or after 2020-01-01."],
  ["early window with supplied synthetic bars", {
    ...windowClaim("2019-12-31", "2020-01-31"),
    data: syntheticData(example.config.universe, "2020-01-01", "2020-01-31"),
  }, "Synthetic claims must start on or after 2020-01-01."],
  ["reversed synthetic window", windowClaim("2025-01-03", "2024-01-01"), "start must not be after end."],
  ["invalid synthetic start", windowClaim("2019-02-29", "2020-06-30"), "Invalid ISO date: 2019-02-29"],
  ["invalid synthetic end", windowClaim("2020-01-01", "2019-13-01"), "Invalid ISO date: 2019-13-01"],
] as const) {
  test(`run reports ${problem} in one line`, (t) => {
    const dir = mkdtempSync(join(tmpdir(), "epsilon-claim-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, "claim.json");
    writeFileSync(file, JSON.stringify(input));
    const { status, stdout, stderr } = runCli("run", file);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, `error: ${message}\n`);
  });
}

test("run accepts the first synthetic date even when warm-up starts earlier", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-claim-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "claim.json");
  const out = join(dir, "out.json");
  writeFileSync(file, JSON.stringify(windowClaim("2020-01-01", "2020-06-30")));
  const { status, stderr } = runCli("run", file, "--out", out);
  assert.equal(status, 0, stderr);
  const artifact = JSON.parse(readFileSync(out, "utf8")) as EvidenceV3;
  assert.equal(artifact.config.start, "2020-01-01");
  assert.ok(artifact.runs[0].observations > 0);
});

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
  [["run"], /^error: run needs a claim file\n$/],
  [["run", "--fail-on", "rejected"], /^error: run needs a claim file\n$/],
  [["verify"], /^error: verify needs an artifact file\n$/],
  [["bogus", "x"], /^error: unknown command "bogus"\n$/],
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

test("run --csv accepts pre-2020 data and reports rows with missing close markers", () => {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-csv-cli-"));
  try {
    const csvRows = ["date,close"];
    const start = new Date("2019-01-02T00:00:00Z");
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
          start: "2019-03-01",
          end: "2019-06-01",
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

// ---------- run --csv: resolving the CSV symbol from the claim universe ----------

// Measured on the pre-change CLI with SPY data in SPY.csv (stable: evidenceId has no timestamp).
const SPY_FINGERPRINT = "3730b598e90ff87f3139822cd62dfb6ba2d15cd668bc4b5746d2cf95863f8384";
const SPY_EVIDENCE_ID = "7f4c96fcfd113741aa8b263417eeff22276e69728f6ed48d26cbdfb10025495d";
const RULE = { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" } as const;

function csvText(symbols: string[], withSymbolColumn: boolean): string {
  const rows = symbols.flatMap((symbol) => cspHistory(symbol, "2024-06-01", "2025-12-31").map((bar) => `${bar.date},${bar.close}${withSymbolColumn ? `,${symbol}` : ""}`));
  return `Date,Close${withSymbolColumn ? ",Symbol" : ""}\n${rows.join("\n")}\n`;
}

const SPY_CSV = csvText(["SPY"], false);

function claimText(universe: string[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    claim: "c",
    rule: RULE,
    config: { strategy: "moving-average-20", start: "2025-01-02", end: "2025-12-31", universe, fee: 0.0005, slippage: 0.01 },
    ...extra,
  });
}

function runCsvCase(files: Record<string, string>, args: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-csv-"));
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    const result = spawnSync(process.execPath, [CLI, ...args], { encoding: "utf8", cwd: dir });
    const out = join(dir, "out.json");
    const artifact = existsSync(out) ? (JSON.parse(readFileSync(out, "utf8")) as EvidenceV3) : null;
    return { result, artifact };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const note = (file: string, symbol: string) => `${file} has no symbol column; using it as ${symbol}`;

test("a CSV without a symbol column uses the single universe symbol and says so", () => {
  const { result, artifact } = runCsvCase(
    { "prices.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"]) },
    ["run", "spy.claim.json", "--csv", "prices.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.equal(result.stdout.split("\n")[0], note("prices.csv", "SPY"));
  assert.match(result.stdout, /Verdict {3}FRAGILE · 4\/5 perturbations pass the rule/);
  assert.equal(artifact?.verdict.verdict, "fragile");
  assert.deepEqual(artifact?.data.symbols, ["SPY"]);
  assert.equal(artifact?.data.fingerprint, SPY_FINGERPRINT);
});

test("a CSV named after its ticker still produces the same evidenceId as before", () => {
  const { result, artifact } = runCsvCase(
    { "SPY.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"]) },
    ["run", "spy.claim.json", "--csv", "SPY.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout.split("\n")[0], note("SPY.csv", "SPY"));
  assert.deepEqual(artifact?.data.symbols, ["SPY"]);
  assert.equal(artifact?.evidenceId, SPY_EVIDENCE_ID);
});

test("an ordinary file name is not read as a ticker (spy_daily.csv)", () => {
  const { result, artifact } = runCsvCase(
    { "spy_daily.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"]) },
    ["run", "spy.claim.json", "--csv", "spy_daily.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 0);
  assert.equal(result.stdout.split("\n")[0], note("spy_daily.csv", "SPY"));
  assert.equal(result.stderr, "");
  assert.deepEqual(artifact?.data.symbols, ["SPY"]);
  assert.equal(artifact?.data.fingerprint, SPY_FINGERPRINT);
});

test("a ticker-looking file name that disagrees with the universe is an error", () => {
  const { result, artifact } = runCsvCase(
    { "QQQ.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"]) },
    ["run", "spy.claim.json", "--csv", "QQQ.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.trim(), 'error: QQQ.csv has no symbol column; the file name looks like the ticker QQQ, not SPY. Rename the file or add a "symbol" column.');
  assert.equal(artifact, null);
});

test("a multi-symbol claim without a symbol column is an error", () => {
  const { result, artifact } = runCsvCase(
    { "prices.csv": SPY_CSV, "both.claim.json": claimText(["SPY", "QQQ"]) },
    ["run", "both.claim.json", "--csv", "prices.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.equal(result.stderr.trim(), 'error: prices.csv has no symbol column, but the claim uses SPY, QQQ. Add a "symbol" column.');
  assert.equal(artifact, null);
});

test("a symbol column lacking a universe symbol names the missing and found symbols", () => {
  const single = runCsvCase(
    { "qqq_prices.csv": csvText(["QQQ"], true), "spy.claim.json": claimText(["SPY"]) },
    ["run", "spy.claim.json", "--csv", "qqq_prices.csv", "--out", "out.json"],
  );
  assert.equal(single.result.status, 1);
  assert.equal(single.result.stdout, "");
  assert.equal(single.result.stderr.trim(), "error: qqq_prices.csv is missing SPY; found QQQ.");
  assert.equal(single.artifact, null);

  const multi = runCsvCase(
    { "mixed.csv": csvText(["SPY", "QQQ"], true), "three.claim.json": claimText(["SPY", "QQQ", "IWM"]) },
    ["run", "three.claim.json", "--csv", "mixed.csv", "--out", "out.json"],
  );
  assert.equal(multi.result.status, 1);
  assert.equal(multi.result.stdout, "");
  assert.equal(multi.result.stderr.trim(), "error: mixed.csv is missing IWM; found SPY, QQQ.");
  assert.equal(multi.artifact, null);
});

test("a multi-symbol claim with a symbol column still runs", () => {
  const { result, artifact } = runCsvCase(
    { "both.csv": csvText(["SPY", "QQQ"], true), "both.claim.json": claimText(["SPY", "QQQ"]) },
    ["run", "both.claim.json", "--csv", "both.csv", "--out", "out.json"],
  );
  assert.equal(result.status, 0);
  assert.equal(result.stderr, "");
  assert.doesNotMatch(result.stdout, /has no symbol column/);
  assert.deepEqual([...(artifact?.data.symbols ?? [])].sort(), ["QQQ", "SPY"]);
});

test("the claim file csv field resolves the symbol the same way", () => {
  const ok = runCsvCase(
    { "prices.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"], { csv: "prices.csv" }) },
    ["run", "spy.claim.json", "--out", "out.json"],
  );
  assert.equal(ok.result.status, 0);
  assert.equal(ok.result.stdout.split("\n")[0], note("prices.csv", "SPY"));
  assert.deepEqual(ok.artifact?.data.symbols, ["SPY"]);

  const mismatch = runCsvCase(
    { "QQQ.csv": SPY_CSV, "spy.claim.json": claimText(["SPY"], { csv: "QQQ.csv" }) },
    ["run", "spy.claim.json", "--out", "out.json"],
  );
  assert.equal(mismatch.result.status, 1);
  assert.equal(mismatch.result.stdout, "");
  assert.equal(mismatch.result.stderr.trim(), 'error: QQQ.csv has no symbol column; the file name looks like the ticker QQQ, not SPY. Rename the file or add a "symbol" column.');
  assert.equal(mismatch.artifact, null);

  const multi = runCsvCase(
    { "prices.csv": SPY_CSV, "both.claim.json": claimText(["SPY", "QQQ"], { csv: "prices.csv" }) },
    ["run", "both.claim.json", "--out", "out.json"],
  );
  assert.equal(multi.result.status, 1);
  assert.equal(multi.result.stdout, "");
  assert.equal(multi.result.stderr.trim(), 'error: prices.csv has no symbol column, but the claim uses SPY, QQQ. Add a "symbol" column.');
  assert.equal(multi.artifact, null);
});

for (const command of ["verify", "prosecute", "badge"]) {
  for (const [shape, text] of [["null", "null"], ["an empty object", "{}"], ["an array", "[]"]] as const) {
    test(`${command} says a file holding ${shape} is not an evidence artifact`, (t) => {
      const dir = mkdtempSync(join(tmpdir(), "epsilon-notevidence-"));
      t.after(() => rmSync(dir, { recursive: true, force: true }));
      const file = join(dir, "artifact.json");
      writeFileSync(file, text);
      const { status, stdout, stderr } = runCli(command, file);
      assert.notEqual(status, 0);
      assert.doesNotMatch(stderr, /Cannot read properties/);
      assert.match(`${stdout}${stderr}`, /epsilon.evidence.v3/);
    });
  }
}

test("run rejects invalid nullTwin method, samples, and blockSize with a clear error", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "epsilon-nulltwin-bad-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [label, badNullTwin, pattern] of [
    ["method", { method: "bootstrp" }, /Unknown null-twin method "bootstrp"/],
    ["samples", { samples: 12.5 }, /samples.*integer/],
    ["blockSize", { blockSize: 2.5 }, /blockSize.*integer/],
  ] as const) {
    const file = join(dir, `${label}.claim.json`);
    writeFileSync(file, claimText(["SPY"], { epsilon: false, nullTwin: badNullTwin }));
    const result = runCli("run", file);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, "", label);
    assert.match(result.stderr, pattern, label);
  }
});
