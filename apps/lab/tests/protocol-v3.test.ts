import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createEvidence, generateSigningKey, investigate, QUICKSTART_INPUT, quickstart, ruleError, signEvidence, verifyCase, verifyEvidence, type CourtCase, type EvidenceCore, type EvidenceV3 } from "../lib/core.ts";
import { runInvestigation, SURFACE_AXES } from "../lib/run-client.ts";
import { checkPublishable, isArtifactHash } from "../lib/evidence-publish.ts";
import { detailLabel, isClientImpactEvent } from "../lib/impact-contract.ts";

const artifact = quickstart();

void test("the lab saves a slippage × window surface in the evidence", async () => {
  const { artifact: result } = await runInvestigation({
    ...QUICKSTART_INPUT, epsilon: false, nullTwin: false,
    surface: { x: SURFACE_AXES.slippage, y: SURFACE_AXES.window },
  });
  assert.deepEqual(result.surface?.x, { axis: "slippage", values: [1, 2, 4, 8, 16, 32] });
  assert.deepEqual(result.surface?.y, { axis: "window", values: [-60, -30, 0, 30, 60, 90] });
  assert.equal(verifyEvidence(result).ok, true);
});

void test("publishing accepts a verified artifact and rejects tampering", async () => {
  const ok = await checkPublishable(artifact);
  assert.equal(ok.ok, true);
  const tampered = await checkPublishable({ ...artifact, claim: "A different claim." });
  assert.equal(tampered.ok, false);
  if (!tampered.ok) assert.equal(tampered.status, 422);
  assert.equal((await checkPublishable([])).ok, false);
  assert.equal(isArtifactHash(artifact.artifactHash), true);
  assert.equal(isArtifactHash("../etc/passwd"), false);
});

void test("publishing verifies every signature", async () => {
  const key = await generateSigningKey();
  const signed = await signEvidence(artifact, key, "tester");
  assert.equal((await checkPublishable(signed)).ok, true);
  const forged = { ...signed, signatures: [{ ...signed.signatures![0], signature: signed.signatures![0].signature.replace(/^./, (char) => (char === "A" ? "B" : "A")) }] };
  assert.equal((await checkPublishable(forged)).ok, false);
});

void test("publishing rejects hash-valid artifacts with missing or invalid required fields", async () => {
  const envelope = ["artifactHash", "signatures", "evidenceId", "generatedAt", "integrity", "format", "software"];
  const core: Record<string, unknown> = Object.fromEntries(Object.entries(artifact).filter(([key]) => !envelope.includes(key)));
  const rebuild = (fields: Record<string, unknown>) => createEvidence(fields as unknown as EvidenceCore, artifact.software, artifact.generatedAt);
  assert.equal(rebuild(core).artifactHash, artifact.artifactHash, "rebuilt core reproduces the original artifact");
  const missing = ["claim", "data", "verdict", "lineage"].map((field) => [field, rebuild(Object.fromEntries(Object.entries(core).filter(([key]) => key !== field)))] as [string, EvidenceV3]);
  const invalid = [
    ["claim", rebuild({ ...core, claim: 42 })],
    ["data", rebuild({ ...core, data: null })],
    ["verdict", rebuild({ ...core, verdict: "survives" })],
    ["lineage", rebuild({ ...core, lineage: "root" })],
  ] as Array<[string, EvidenceV3]>;
  for (const [field, candidate] of [...missing, ...invalid]) {
    assert.equal(verifyEvidence(candidate).ok, true, `${field}: hashes must still verify`);
    const check = await checkPublishable(candidate);
    assert.equal(check.ok, false, field);
    if (!check.ok) {
      assert.equal(check.status, 422, field);
      assert.ok(check.error.includes(field), `${field}: error must name the field, got: ${check.error}`);
    }
  }
  assert.equal((await checkPublishable(artifact)).ok, true, "complete artifacts still pass");
});

void test("protocol event details reduce to one short label", () => {
  assert.equal(isClientImpactEvent("epsilon_profile"), true);
  assert.equal(isClientImpactEvent("verified_historical_run"), false);
  assert.equal(detailLabel({ verdict: "fragile" }), "verdict:fragile");
  assert.equal(detailLabel({ mode: "case-001" }), "mode:case-001");
  assert.equal(detailLabel({ mode: "Some Name <script>" }), null);
  assert.equal(detailLabel(null), null);
});

void test("the court bundle matches the case files and every case verifies", () => {
  const bundle = JSON.parse(readFileSync(new URL("../data/court-bundle.json", import.meta.url), "utf8")) as { cases: CourtCase[]; artifacts: Record<string, EvidenceV3> };
  assert.deepEqual(bundle.cases.map((item) => item.id), ["case-001", "case-d1", "exp-001"]);
  for (const courtCase of bundle.cases) {
    assert.equal(verifyCase(courtCase), true, courtCase.id);
    const file = JSON.parse(readFileSync(new URL(`../../../cases/court/${courtCase.id}.json`, import.meta.url), "utf8")) as CourtCase;
    assert.equal(file.caseHash, courtCase.caseHash);
    for (const exhibit of courtCase.exhibits.filter((item) => item.kind === "evidence-v3")) {
      const cited = bundle.artifacts[exhibit.hash];
      assert.ok(cited, `${courtCase.id} cites a missing artifact`);
      assert.equal(verifyEvidence(cited).ok, true);
    }
  }
  assert.equal(bundle.cases.find((item) => item.id === "case-001")?.ruling.outcome, "claim-falls");
});

void test("already-published artifacts with legacy max_drawdown rules still verify while new impossible rules are refused", async () => {
  const legacy = investigate({
    claim: "Legacy drawdown artifact.",
    rule: { metric: "max_drawdown", operator: "lt", threshold: 15, perturbationScope: "all" },
    config: artifact.config,
    epsilon: false,
    nullTwin: false,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(verifyEvidence(legacy).ok, true);
  assert.equal((await checkPublishable(legacy)).ok, true);
  assert.ok(ruleError({ metric: "max_drawdown", operator: "lt", threshold: 5, perturbationScope: "all" }));
  assert.ok(ruleError({ metric: "max_drawdown", operator: "lte", threshold: 0, perturbationScope: "all" }));
  assert.ok(ruleError({ metric: "max_drawdown", operator: "gt", threshold: 0, perturbationScope: "all" }));
  assert.equal(ruleError({ metric: "max_drawdown", operator: "gt", threshold: -15, perturbationScope: "all" }), null);
  assert.equal(ruleError({ metric: "max_drawdown", operator: "gte", threshold: 0, perturbationScope: "all" }), null);
});
