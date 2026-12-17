// Builds the court cases from recorded results and v3 re-trials:
//   node cases/build.ts
// Recorded results are transcribed from their dated public records and never
// edited; re-trials are recomputed by packages/core and stored as verifiable
// artifacts in cases/artifacts/. Re-running this script must reproduce every
// file byte for byte (CI checks it).

import { readFileSync, writeFileSync } from "node:fs";
import { charges, digest, evaluateVerdict, fileCase, investigate, type CourtCase, type EvidenceV3, type Exhibit, type FalsificationRule, type RunResult } from "../packages/core/src/index.ts";

const root = new URL("../", import.meta.url);
const read = (path: string) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const FIXED_TIME = "2026-12-12T00:00:00.000Z";

function saveArtifact(artifact: EvidenceV3): string {
  const path = `cases/artifacts/${artifact.artifactHash}.json`;
  writeFileSync(new URL(path, root), JSON.stringify(artifact, null, 1) + "\n");
  return path;
}

function retrialExhibit(id: string, title: string, artifact: EvidenceV3, verdict: Exhibit["verdict"] = artifact.verdict.verdict): Exhibit {
  return {
    id, kind: "evidence-v3", title, hash: artifact.artifactHash, dataMode: artifact.data.mode, dataFingerprint: artifact.data.fingerprint, verdict,
    summary: `Baseline ${artifact.runs[0].returnPct}% · ${artifact.verdict.survivalCount}/${artifact.verdict.testedCount} perturbations pass · ${artifact.verdict.verdict}. Recomputed by this repository; the artifact verifies.`,
    location: saveArtifact(artifact), recordedAt: FIXED_TIME, verified: true,
  };
}

function prosecution(artifact: EvidenceV3, exhibit: string) {
  return charges(artifact).slice(0, 3).map((charge) => ({ by: "prosecution" as const, text: `${charge.text} (${charge.evidence})`, exhibit }));
}

// ---------- Case 001 ----------
const case001 = read("apps/lab/data/cases/historical-sensitivity-001.json");
const rule001 = case001.falsificationRule as FalsificationRule;
const recorded001 = { baseline: -7.75, fee: -8.67, slippage: -7.89, window: -8.35, spyOnly: -7.22, joint: -9.24, passing: "0/5", verdict: "rejected", recordedAt: "2026-09-13" };
const retrial001 = investigate({
  claim: case001.claim, falsification: "Net total return strictly greater than 0 in all five perturbations.", rule: rule001,
  config: { strategy: "momentum-2pct", start: case001.start, end: case001.end, universe: case001.universe, fee: case001.fee, slippage: case001.slippage },
  nullTwin: { samples: 100, seed: "case-001" }, generatedAt: FIXED_TIME,
});
const cases: CourtCase[] = [];
cases.push(fileCase({
  id: "case-001", title: "Case 001 · Momentum (2%) on SPY + QQQ survives execution costs", scope: "market", filedAt: "2026-09-13",
  claim: case001.claim, rule: rule001,
  exhibits: [
    { id: "001-A", kind: "recorded-snapshot", title: "Maintainer observation, Massive adjusted daily bars", hash: digest(recorded001), dataMode: "provider", dataFingerprint: null, verdict: "rejected", summary: "Baseline −7.75%; fee ×5 −8.67%; slippage ×5 −7.89%; window +30d −8.35%; SPY only −7.22%; joint −9.24%; 0/5 pass; rejected. Hash covers the transcribed figures only.", location: "https://github.com/DresdenGman/EPSILON-trading-simulator/pull/24#issuecomment-5652344901", recordedAt: "2026-09-13", verified: false },
    retrialExhibit("001-B", "v3 method re-trial on the CSP-v1 synthetic market (same inputs, different data)", retrial001),
  ],
  arguments: [
    { by: "prosecution", text: "The baseline already fails the rule (−7.75%). Fee ×5 and slippage ×5 only add cost, so with a negative baseline they fail by construction: two of the five failures carry no new information.", exhibit: "001-A" },
    { by: "defence", text: "Inputs were fixed before the first recorded run and were not changed after the result; the rejection is retained, not hidden (docs/REFERENCE_CASE.md)." },
    ...prosecution(retrial001, "001-B"),
    { by: "defence", text: "The synthetic re-trial exercises the same configuration through the v3 engine; it says nothing about SPY or QQQ and is excluded from the ruling by rule." },
  ],
  caveats: ["001-A is a maintainer observation, not an independent reproduction.", "Provider bars are licensed and not redistributed; 001-A cannot be recomputed from this repository."],
}));

// ---------- Case D1 ----------
const d1 = read("docs/demo-run-d1.json");
const d1Runs = (d1.runs as Array<Record<string, unknown>>).map((run, index) => ({ ...run, category: index === 0 ? "baseline" : "x", trades: 1, status: "succeeded" }) as unknown as RunResult);
const d1Recomputed = evaluateVerdict(d1Runs, d1.rule as FalsificationRule);
const d1Matches = d1Recomputed.verdict === d1.verdict.verdict && d1Recomputed.survivalCount === d1.verdict.survivalCount && d1Recomputed.nearestFailure?.runId === d1.verdict.nearestFailure.runId;
cases.push(fileCase({
  id: "case-d1", title: "Case D1 · The case 001 method on public Yahoo Finance data", scope: "market", filedAt: "2026-09-25",
  claim: case001.claim, rule: d1.rule as FalsificationRule,
  exhibits: [
    { id: "D1-A", kind: "recorded-snapshot", title: "Public-data run (Yahoo adjclose, engine b5ab906)", hash: digest(d1), dataMode: "provider", dataFingerprint: d1.dataFingerprint, verdict: "rejected", summary: `Baseline ${d1.runs[0].returnPct}%; ${d1.verdict.survivalCount}/${d1.verdict.testedCount} pass; nearest failure ${d1.verdict.nearestFailure.label}; largest sensitivity ${d1.verdict.largestSensitivity.label} (${d1.verdict.largestSensitivity.delta}).`, location: "docs/demo-run-d1.json", recordedAt: "2026-09-25", verified: false },
    { id: "D1-B", kind: "replication", title: "Verdict recomputed by the v3 verdict rules from D1's recorded runs", hash: digest(d1Recomputed), dataMode: "provider", dataFingerprint: d1.dataFingerprint, verdict: d1Recomputed.verdict, summary: d1Matches ? `v3 rules reproduce the recorded verdict: ${d1Recomputed.verdict}, ${d1Recomputed.survivalCount}/${d1Recomputed.testedCount}, nearest failure ${d1Recomputed.nearestFailure?.label}.` : "v3 rules do NOT reproduce the recorded verdict.", location: "cases/build.ts", recordedAt: FIXED_TIME, verified: d1Matches },
  ],
  arguments: [
    { by: "prosecution", text: "Same method, different vendor: −8.53% here against −7.75% in case 001. The 0.78-point gap shows vendor adjustment alone moves the baseline by about a tenth of its size." },
    { by: "defence", text: "Both datasets give a negative baseline and 0/5; the qualitative outcome does not depend on the vendor (docs/PUBLIC_DATA_DEMONSTRATION_D1.md)." },
    { by: "prosecution", text: "D1-A and D1-B share one dataset; they are one piece of evidence, not two. Raw Yahoo bars are not stored, so the engine result itself cannot be recomputed here.", exhibit: "D1-B" },
  ],
  caveats: ["D1 is a same-method / different-data demonstration, not an independent reproduction of case 001."],
}));

// ---------- EXP-001 ----------
const expRule: FalsificationRule = { metric: "net_return", operator: "lte", threshold: 0, perturbationScope: "all" };
const expBase = { strategy: "legacy-service-momentum", universe: ["AAPL", "MSFT", "NVDA"], fee: 0.0001, slippage: 0.01, minFee: 1, capital: 100_000, lag: 1 };
const expPerturbation = [{ id: "epsilon-slippage", label: "Slippage +$0.01 (×2)", edits: [{ category: "cost" as const, slippage: 2 }] }];
const expPrimary = investigate({ claim: "EXP-001 primary: the sign of the result is preserved under +$0.01/share slippage.", rule: expRule, config: { ...expBase, start: "2026-04-01", end: "2026-07-01" }, perturbations: expPerturbation, nullTwin: false, epsilon: ["slippage", "fee", "lag"], generatedAt: FIXED_TIME });
const expReplication = investigate({ claim: "EXP-001 replication: the sign of the result is preserved under +$0.01/share slippage.", rule: expRule, config: { ...expBase, start: "2026-01-01", end: "2026-03-31" }, perturbations: expPerturbation, nullTwin: false, epsilon: ["slippage", "fee", "lag"], generatedAt: FIXED_TIME });
const preserved = (artifact: EvidenceV3): Exhibit["verdict"] => artifact.verdict.verdict === "inconclusive" ? "inconclusive" : Math.sign(artifact.runs[0].returnPct) === Math.sign(artifact.runs[1].returnPct) || (artifact.runs[0].returnPct <= 0 && artifact.runs[1].returnPct <= 0) ? "preserved" : "reversed";
cases.push(fileCase({
  id: "exp-001", title: "EXP-001 · Momentum's sign under +$0.01 slippage (CSP-v1, primary + replication)", scope: "method", filedAt: "2026-08-10",
  claim: "On AAPL, MSFT and NVDA, the service momentum strategy's return keeps its sign when slippage rises by $0.01 per share, in the primary quarter and in the previous-quarter replication.",
  rule: expRule,
  exhibits: [
    { id: "EXP-A", kind: "recorded-snapshot", title: "Recorded primary 2026-04-01..07-01 (legacy Python engine)", hash: digest({ baseline: -0.57, epsilon: -0.58, trades: [11, 11] }), dataMode: "controlled-synthetic", dataFingerprint: expPrimary.data.fingerprint, verdict: "preserved", summary: "−0.57% → −0.58%, 11 → 11 trades, PRESERVED. Possibly computed with a 90-day history cap that leaves no warm-up.", location: "docs/EVIDENCE.md", recordedAt: "2026-08-10", verified: false },
    { id: "EXP-B", kind: "recorded-snapshot", title: "Recorded replication 2026-01-01..03-31 (legacy Python engine)", hash: digest({ baseline: -0.61, epsilon: -0.62, trades: [16, 16] }), dataMode: "controlled-synthetic", dataFingerprint: expReplication.data.fingerprint, verdict: "preserved", summary: "−0.61% → −0.62%, 16 → 16 trades, PRESERVED.", location: "docs/EVIDENCE.md", recordedAt: "2026-08-10", verified: false },
    retrialExhibit("EXP-C", "v3 re-trial, primary quarter (weight engine, full warm-up)", expPrimary, preserved(expPrimary)),
    retrialExhibit("EXP-D", "v3 re-trial, replication quarter (weight engine, full warm-up)", expReplication, preserved(expReplication)),
  ],
  arguments: [
    { by: "prosecution", text: "The recorded snapshot may have been computed with only 90 days of history, leaving the primary window without indicator warm-up. Its numbers are not comparable to a run with warm-up.", exhibit: "EXP-A" },
    { by: "defence", text: "The v3 re-trials use full warm-up and keep the recorded result rather than overwriting it; both are filed side by side." },
    { by: "prosecution", text: "A sign rule on a near-zero, non-positive baseline is weak: preserving 'non-positive' needs no edge at all.", exhibit: "EXP-C" },
    { by: "prosecution", text: `The v3 rule (return ≤ 0 under the perturbation) specialises the sign rule to the recorded non-positive baseline; it was written after that baseline was known.` },
  ],
  caveats: ["Recorded snapshots and v3 re-trials of the same window share one CSP-v1 dataset fingerprint, so the four exhibits count as two independent datasets.", "All EXP-001 exhibits use the CSP-v1 synthetic market; the case is about the method, not about the three stocks.", "v3 translates the legacy cash-and-shares strategy into the weight engine (target weight 0.15, lag 1 for the original next-close fills); trade counts are not directly comparable."],
}));

for (const courtCase of cases) writeFileSync(new URL(`cases/court/${courtCase.id}.json`, root), JSON.stringify(courtCase, null, 1) + "\n");
writeFileSync(new URL("cases/court/index.json", root), JSON.stringify(cases.map(({ id, title, ruling, caseHash, exhibits, scope }) => ({ id, title, scope, outcome: ruling.outcome, exhibits: exhibits.length, caseHash })), null, 1) + "\n");
// One bundle for the lab's /court pages: every case plus every v3 artifact it cites.
const artifacts: Record<string, EvidenceV3> = {};
for (const artifact of [retrial001, expPrimary, expReplication]) artifacts[artifact.artifactHash] = artifact;
writeFileSync(new URL("apps/lab/data/court-bundle.json", root), JSON.stringify({ generatedBy: "cases/build.ts", cases, artifacts }) + "\n");
console.log(cases.map((item) => `${item.id}: ${item.ruling.outcome} — ${item.ruling.reasons.join(" ")}`).join("\n"));
console.log(`EXP primary ${expPrimary.runs.map((run) => run.returnPct)}, replication ${expReplication.runs.map((run) => run.returnPct)}; 001 retrial ${retrial001.runs[0].returnPct} ${retrial001.verdict.verdict}; D1 match ${d1Matches}`);
