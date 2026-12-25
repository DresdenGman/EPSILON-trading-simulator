#!/usr/bin/env node
// EPSILON command line.
//   node packages/core/bin/epsilon.ts quickstart [--out artifact.json]
//   node packages/core/bin/epsilon.ts run claim.json [--out artifact.json] [--csv data.csv] [--fail-on rejected,fragile] [--summary summary.md]
//   node packages/core/bin/epsilon.ts verify artifact.json
//   node packages/core/bin/epsilon.ts prosecute artifact.json
//   node packages/core/bin/epsilon.ts badge artifact.json > badge.svg

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { badgeSvg, describeAxis, investigate, isRule, parseCsv, csvHasSymbolColumn, csvProvenance, prosecute, publicKeyFingerprint, quickstart, SYMBOL_PATTERN, verifyEvidence, verifyEvidenceV2, verifySignature, type EvidenceV3, type InvestigationInput, type Signature } from "../src/index.ts";

const args = process.argv.slice(2);
const option = (name: string) => { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : undefined; };
const positional = args.filter((arg, index) => !arg.startsWith("--") && !(index > 0 && args[index - 1].startsWith("--")));
const [command, file] = positional;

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

function gate(artifact: EvidenceV3, source: string, failOn: string[]) {
  const summaryFile = option("--summary");
  if (summaryFile) appendFileSync(summaryFile, markdownRow(artifact, source) + "\n");
  if (failOn.includes(artifact.verdict.verdict)) {
    console.error(`\nverdict ${artifact.verdict.verdict} is listed in --fail-on`);
    process.exitCode = 3;
  }
}

function save(artifact: EvidenceV3) {
  const out = option("--out");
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

async function verifySignatures(artifact: EvidenceV3): Promise<boolean> {
  const signatures = artifact.signatures ?? [];
  let allOk = true;
  for (const [index, signature] of signatures.entries()) {
    const ok = await verifySignature(artifact.artifactHash, signature);
    const label = `signature ${index + 1}/${signatures.length} · Ed25519 · key ${shortKey(signature)}`;
    // signer and signedAt are not covered by the signature, so escape them before printing.
    const signer = ok && signature.signer ? ` · signer ${JSON.stringify(signature.signer)}` : "";
    const signed = signature.signedAt ? ` · signed ${String(signature.signedAt).slice(0, 10).replace(/[^\d-]/g, "?")}` : "";
    console.log(ok ? `OK  ${label}${signer}${signed}` : `FAIL  ${label} · does not match this artifactHash`);
    allOk &&= ok;
  }
  return allOk;
}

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
  const found = Object.keys(parsed.series);
  const missing = universe.filter((item) => !found.includes(item));
  if (missing.length) throw new Error(`${fileName} is missing ${missing.join(", ")}; found ${found.join(", ")}.`);
  return { series: parsed.series, provenance: csvProvenance(parsed.series, parsed.adjusted, fileName) };
}

try {
  if (command === "quickstart") {
    const artifact = quickstart();
    console.log(summary(artifact));
    save(artifact);
  } else if (command === "run" && file) {
    const parsedFailOn = parseFailOn(option("--fail-on"));
    if (parsedFailOn.invalid !== undefined) {
      console.error(`error: unknown verdict "${parsedFailOn.invalid}" in --fail-on (expected ${VALID_VERDICTS.join(", ")})`);
      process.exitCode = 2;
    } else {
      const input = JSON.parse(readFileSync(file, "utf8")) as InvestigationInput & { csv?: string };
      if (!isRule(input.rule)) throw new Error("claim file needs a valid `rule` {metric, operator, threshold, perturbationScope}.");
      const csv = option("--csv") ?? (input.csv ? resolve(dirname(file), input.csv) : undefined);
      if (csv) input.data = csvData(csv, input.config.universe ?? []);
      const artifact = investigate(input);
      console.log(summary(artifact));
      save(artifact);
      gate(artifact, file, parsedFailOn.values);
    }
  } else if (command === "verify" && file) {
    const artifact = JSON.parse(readFileSync(file, "utf8"));
    if (artifact.format === "epsilon.evidence.v2") { const ok = verifyEvidenceV2(artifact); console.log(ok ? "OK  evidence v2 checksum matches" : "FAIL  evidence v2 checksum does not match"); process.exitCode = ok ? 0 : 1; }
    else { const result = verifyEvidence(artifact); console.log(result.ok ? `OK  ${result.format} evidenceId and artifactHash match` : `FAIL  ${result.reason}`); const signaturesOk = await verifySignatures(artifact); process.exitCode = result.ok && signaturesOk ? 0 : 1; }
  } else if (command === "prosecute" && file) {
    console.log(prosecute(JSON.parse(readFileSync(file, "utf8"))));
  } else if (command === "badge" && file) {
    process.stdout.write(badgeSvg(JSON.parse(readFileSync(file, "utf8"))));
  } else {
    console.log("usage: epsilon <quickstart | run claim.json | verify artifact.json (hashes and signatures) | prosecute artifact.json | badge artifact.json> [--out file] [--csv file] [--fail-on verdicts] [--summary file]");
    process.exitCode = command ? 2 : 0;
  }
} catch (error) {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
