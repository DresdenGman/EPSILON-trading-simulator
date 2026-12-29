#!/usr/bin/env node
// EPSILON command line.
//   node packages/core/bin/epsilon.ts quickstart [--out artifact.json]
//   node packages/core/bin/epsilon.ts run claim.json [--out artifact.json] [--csv data.csv] [--fail-on rejected,fragile] [--summary summary.md]
//   node packages/core/bin/epsilon.ts verify artifact.json [more.json ...]
//   node packages/core/bin/epsilon.ts prosecute artifact.json
//   node packages/core/bin/epsilon.ts badge artifact.json > badge.svg

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { badgeSvg, csvHasSymbolColumn, csvProvenance, describeAxis, investigate, isRule, parseCsv, prosecute, publicKeyFingerprint, quickstart, ruleError, SYMBOL_PATTERN, verifyEvidence, verifyEvidenceV2, verifySignature, type EvidenceV3, type InvestigationInput, type Signature } from "../src/index.ts";

/** The command line itself is wrong: exit code 2, before anything runs. */
class UsageError extends Error {}

function parseCommandLine() {
  const options = { out: { type: "string" }, csv: { type: "string" }, "fail-on": { type: "string" }, summary: { type: "string" }, help: { type: "boolean" } } as const;
  let parsed;
  try {
    parsed = parseArgs({ options, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message.replace(/\n/g, " "));
  }
  const { values, positionals: [command, ...files] } = parsed;
  if (values.help) return { values, command: undefined, files: [] };
  // An empty --fail-on is meant (never fail on a verdict); an empty file name is an unset shell variable.
  for (const name of ["out", "csv", "summary"] as const) {
    if (values[name] === "") throw new UsageError(`--${name} needs a file name`);
  }
  if (command === undefined) return { values, command, files };
  const needs: Record<string, string> = { quickstart: "", run: "a claim file", verify: "an artifact file", prosecute: "an artifact file", badge: "an artifact file" };
  if (!Object.hasOwn(needs, command)) throw new UsageError(`unknown command "${command}"`);
  if (needs[command] && !files[0]) throw new UsageError(`${command} needs ${needs[command]}`);
  const limit = { quickstart: 0, run: 1, prosecute: 1, badge: 1 }[command];
  if (limit !== undefined && files.length > limit) throw new UsageError(`unexpected argument "${files[limit]}" after ${command}`);
  return { values, command, files };
}

function summary(artifact: EvidenceV3): string {
  const lines = [
    `Claim     ${artifact.claim}`,
    `Data      ${artifact.data.mode} · ${artifact.data.source}`,
    `Verdict   ${artifact.verdict.verdict.toUpperCase()} · ${artifact.verdict.survivalCount}/${artifact.verdict.testedCount} perturbations pass the rule`,
    "",
    "Run                         Return %   Sharpe   Max DD %",
    ...[...artifact.runs, ...(artifact.benchmark ? [artifact.benchmark] : [])].map((run) => `${run.label.padEnd(26).slice(0, 26)}  ${run.status === "succeeded" ? `${run.returnPct.toFixed(2).padStart(8)}  ${run.sharpe.toFixed(3).padStart(7)}  ${run.drawdown.toFixed(2).padStart(9)}` : `failed: ${run.error}`}`),
  ];
  if (artifact.epsilon) {
    lines.push("", "Breaking distance ε* (how far each assumption can move before the rule fails)");
    for (const axis of artifact.epsilon.axes) lines.push(`  ${describeAxis(axis)}`);
    if (artifact.epsilon.weakest) lines.push(`  Weakest axis: ${artifact.epsilon.weakest.axis}`);
  }
  if (artifact.statistics?.nullTwin) lines.push("", `Null twin  p = ${artifact.statistics.nullTwin.pValue} (${artifact.statistics.nullTwin.samples} ${artifact.statistics.nullTwin.method} surrogates)`);
  if (artifact.statistics?.deflatedSharpe) lines.push(`Deflated Sharpe confidence ${(artifact.statistics.deflatedSharpe.dsr * 100).toFixed(1)}% over ${artifact.statistics.trialCount} trial(s)`);
  lines.push("", `evidenceId   ${artifact.evidenceId}`, `artifactHash ${artifact.artifactHash}`);
  return lines.join("\n");
}

/** One Markdown table row per artifact, for CI job summaries. */
function markdownRow(artifact: EvidenceV3, source: string): string {
  const weakest = artifact.epsilon?.weakest ? artifact.epsilon.axes.find((axis) => axis.axis === artifact.epsilon?.weakest?.axis) : undefined;
  const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");
  return `| ${cell(source)} | ${cell(artifact.claim)} | **${artifact.verdict.verdict}** ${artifact.verdict.survivalCount}/${artifact.verdict.testedCount} | ${weakest ? cell(describeAxis(weakest)) : "—"} | \`${artifact.artifactHash.slice(0, 16)}\` |`;
}

const VALID_VERDICTS = ["survives", "fragile", "rejected", "inconclusive"] as const;

function parseFailOn(raw: string | undefined): { values: string[]; invalid?: string } {
  const values = (raw ?? "").split(",").map((item) => item.trim()).filter(Boolean);
  for (const item of values) {
    if (!(VALID_VERDICTS as readonly string[]).includes(item.toLowerCase())) {
      return { values: [], invalid: item };
    }
  }
  return { values: values.map((item) => item.toLowerCase()) };
}

function gate(artifact: EvidenceV3, source: string, failOn: string[], summaryFile: string | undefined) {
  if (summaryFile) appendFileSync(summaryFile, markdownRow(artifact, source) + "\n");
  if (failOn.includes(artifact.verdict.verdict)) {
    console.error(`\nverdict ${artifact.verdict.verdict} is listed in --fail-on`);
    process.exitCode = 3;
  }
}

function save(artifact: EvidenceV3, out: string | undefined) {
  if (out) { writeFileSync(out, JSON.stringify(artifact, null, 2) + "\n"); console.log(`\nWrote ${out}`); }
}

function shortKey(signature: Signature): string {
  try {
    const fingerprint = publicKeyFingerprint(signature.publicKey);
    return `${fingerprint.slice(0, 4)}…${fingerprint.slice(-4)}`;
  } catch {
    return "unreadable";
  }
}

async function verifySignatures(artifact: EvidenceV3, prefix: string): Promise<boolean> {
  const signatures = artifact.signatures ?? [];
  let allOk = true;
  for (const [index, signature] of signatures.entries()) {
    const ok = await verifySignature(artifact.artifactHash, signature);
    const label = `${prefix}signature ${index + 1}/${signatures.length} · Ed25519 · key ${shortKey(signature)}`;
    // signer and signedAt are not covered by the signature, so escape them before printing.
    const signer = ok && signature.signer ? ` · signer ${JSON.stringify(signature.signer)}` : "";
    const signed = signature.signedAt ? ` · signed ${String(signature.signedAt).slice(0, 10).replace(/[^\d-]/g, "?")}` : "";
    console.log(ok ? `OK  ${label}${signer}${signed}` : `FAIL  ${label} · does not match this artifactHash`);
    allOk &&= ok;
  }
  return allOk;
}

function readEvidence(file: string): EvidenceV3 {
  const artifact = JSON.parse(readFileSync(file, "utf8"));
  if (artifact === null || typeof artifact !== "object" || Array.isArray(artifact) || artifact.format !== "epsilon.evidence.v3") {
    throw new Error(`${file} is not an epsilon.evidence.v3 artifact.`);
  }
  return artifact;
}

async function verifyFile(file: string, prefix: string): Promise<boolean> {
  const artifact = JSON.parse(readFileSync(file, "utf8"));
  if (artifact === null || typeof artifact !== "object" || Array.isArray(artifact)) {
    console.log(`FAIL  ${prefix}Expected epsilon.evidence.v3.`);
    return false;
  }
  if (artifact.format === "epsilon.evidence.v2") {
    const ok = verifyEvidenceV2(artifact);
    console.log(ok ? `OK  ${prefix}evidence v2 checksum matches` : `FAIL  ${prefix}evidence v2 checksum does not match`);
    return ok;
  }
  const result = verifyEvidence(artifact);
  console.log(result.ok ? `OK  ${prefix}${result.format} evidenceId and artifactHash match` : `FAIL  ${prefix}${result.reason}`);
  const signaturesOk = await verifySignatures(artifact, prefix);
  return result.ok && signaturesOk;
}

/** Series + provenance for a --csv file, naming the symbols from the claim's universe. */
function csvData(csv: string, universe: string[]) {
  const fileName = basename(csv);
  const text = readFileSync(csv, "utf8");
  let parsed: ReturnType<typeof parseCsv>;
  if (csvHasSymbolColumn(text)) {
    parsed = parseCsv(text);
  } else if (universe.length > 1) {
    throw new Error(`${fileName} has no symbol column, but the claim uses ${universe.join(", ")}. Add a "symbol" column.`);
  } else {
    const stem = fileName.replace(/\..*$/, "");
    const symbol = universe[0];
    if (symbol !== undefined && SYMBOL_PATTERN.test(stem) && stem !== symbol) {
      throw new Error(`${fileName} has no symbol column; the file name looks like the ticker ${stem}, not ${symbol}. Rename the file or add a "symbol" column.`);
    }
    parsed = parseCsv(text, symbol);
    if (symbol !== undefined) console.log(`${fileName} has no symbol column; using it as ${symbol}`);
  }
  if (parsed.skippedRows > 0) {
    console.error(`note: skipped ${parsed.skippedRows} CSV ${parsed.skippedRows === 1 ? "row" : "rows"} with missing close values`);
  }
  const found = Object.keys(parsed.series);
  const missing = universe.filter((item) => !found.includes(item));
  if (missing.length) throw new Error(`${fileName} is missing ${missing.join(", ")}; found ${found.join(", ")}.`);
  return { series: parsed.series, provenance: csvProvenance(parsed.series, parsed.adjusted, fileName) };
}

try {
  const { values, command, files } = parseCommandLine();
  const [file] = files;
  if (command === "quickstart") {
    const artifact = quickstart();
    console.log(summary(artifact));
    save(artifact, values.out);
  } else if (command === "run" && file) {
    const parsedFailOn = parseFailOn(values["fail-on"]);
    if (parsedFailOn.invalid !== undefined) {
      console.error(`error: unknown verdict "${parsedFailOn.invalid}" in --fail-on (expected ${VALID_VERDICTS.join(", ")})`);
      process.exitCode = 2;
    } else {
      const input = JSON.parse(readFileSync(file, "utf8")) as InvestigationInput & { csv?: string };
      if (input === null || typeof input !== "object" || Array.isArray(input)) throw new Error("claim file must be a JSON object.");
      if (!isRule(input.rule)) throw new Error("claim file needs a valid `rule` {metric, operator, threshold, perturbationScope}.");
      const problem = ruleError(input.rule);
      if (problem) throw new Error(problem);
      if (input.config === null || typeof input.config !== "object" || Array.isArray(input.config)) throw new Error("claim file needs a `config` object.");
      if (typeof input.claim !== "string" || !input.claim.trim()) throw new Error("claim file needs a non-empty `claim` string.");
      const csv = values.csv ?? (input.csv ? resolve(dirname(file), input.csv) : undefined);
      if (csv) input.data = csvData(csv, input.config.universe ?? []);
      const artifact = investigate(input);
      console.log(summary(artifact));
      save(artifact, values.out);
      gate(artifact, file, parsedFailOn.values, values.summary);
    }
  } else if (command === "verify" && file) {
    for (const path of files) {
      const prefix = files.length > 1 ? `${path} · ` : "";
      try {
        if (!(await verifyFile(path, prefix))) process.exitCode = 1;
      } catch (error) {
        // An unreadable file must not hide the results of the ones after it.
        console.error(`error: ${prefix}${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
      }
    }
  } else if (command === "prosecute" && file) {
    console.log(prosecute(readEvidence(file)));
  } else if (command === "badge" && file) {
    process.stdout.write(badgeSvg(readEvidence(file)));
  } else {
    console.log("usage: epsilon <quickstart | run claim.json | verify artifact.json... (hashes and signatures) | prosecute artifact.json | badge artifact.json> [--out file] [--csv file] [--fail-on verdicts] [--summary file]");
    process.exitCode = command ? 2 : 0;
  }
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
