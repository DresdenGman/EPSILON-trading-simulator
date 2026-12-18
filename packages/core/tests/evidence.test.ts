import assert from "node:assert/strict";
import { test } from "node:test";
import { badgeSvg, cardSvg, decodePortable, encodePortable, forkLineage, generateSigningKey, publicKeyFingerprint, signEvidence, verifyEvidence, verifyEvidenceV2, verifySignature } from "../src/evidence.ts";
import { investigate, quickstart } from "../src/investigate.ts";
import { digest, stableStringify } from "../src/hash.ts";

const artifact = quickstart();

test("quickstart artifact is deterministic and verifies", () => {
  const again = quickstart();
  assert.equal(again.artifactHash, artifact.artifactHash);
  assert.deepEqual(verifyEvidence(artifact), { ok: true, format: "epsilon.evidence.v3", evidenceIdOk: true, artifactHashOk: true, reason: undefined });
  assert.equal(artifact.data.mode, "controlled-synthetic");
  assert.ok(artifact.epsilon && artifact.epsilon.axes.length === 5);
  assert.ok(artifact.statistics?.nullTwin);
  assert.equal(artifact.runs.length, 6);
  assert.equal(artifact.benchmark?.category, "benchmark");
});

test("any change to covered content is detected", () => {
  const tampered = { ...artifact, runs: artifact.runs.map((run, i) => (i === 0 ? { ...run, returnPct: run.returnPct + 0.01 } : run)) };
  assert.equal(verifyEvidence(tampered).ok, false);
  assert.equal(verifyEvidence({ ...artifact, claim: artifact.claim + " " }).ok, false);
  const regenerated = { ...artifact, generatedAt: "2030-01-01T00:00:00.000Z" };
  const result = verifyEvidence(regenerated);
  assert.equal(result.evidenceIdOk, true, "evidenceId ignores generation time");
  assert.equal(result.artifactHashOk, false);
});

test("canonical JSON is key-order independent and rejects non-finite numbers", () => {
  assert.equal(stableStringify({ b: 1, a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":1}');
  assert.equal(digest({ a: 1, b: 2 }), digest({ b: 2, a: 1 }));
  assert.throws(() => stableStringify({ a: Number.NaN }));
});

test("evidence v2 artifacts still verify with the v2 canonicalization", async () => {
  // Generate a v2 artifact with the lab's original v2 code and check both verifiers agree.
  const v2 = await import("../../../apps/lab/lib/evidence-contract.ts");
  const created = await v2.createEvidenceArtifact({ claim: "Zebra apple ordering", falsificationRule: { metric: "net_return", operator: "gt", threshold: 0, perturbationScope: "all" }, a: 1, B: 2, _z: [1, { y: 1, X: 2 }] }, "2026-01-01T00:00:00.000Z") as Record<string, unknown>;
  assert.equal(await v2.verifyEvidenceArtifact(created), true);
  assert.equal(verifyEvidenceV2(created), true);
  assert.equal(verifyEvidenceV2({ ...created, claim: "tampered" }), false);
});

test("Ed25519 signatures bind a key to the artifact hash", async () => {
  const keys = await generateSigningKey();
  const signed = await signEvidence(artifact, keys, "tester", "2026-01-01T00:00:00.000Z");
  assert.equal(verifyEvidence(signed).ok, true, "signatures are outside the hashed scope");
  const signature = signed.signatures![0];
  assert.equal(await verifySignature(signed.artifactHash, signature), true);
  assert.equal(await verifySignature("0".repeat(64), signature), false);
  assert.equal(await verifySignature(signed.artifactHash, { ...signature, signature: signature.signature.replace(/^./, (c) => (c === "A" ? "B" : "A")) }), false);
  assert.equal(publicKeyFingerprint(signature.publicKey).length, 16);
});

test("portable links round-trip and are bounded", async () => {
  const encoded = await encodePortable(artifact);
  assert.ok(encoded.startsWith("e3."));
  const decoded = await decodePortable(encoded);
  assert.equal(decoded.artifactHash, artifact.artifactHash);
  assert.equal(verifyEvidence(decoded).ok, true);
  await assert.rejects(decodePortable("g1.abc"));
  await assert.rejects(decodePortable("e3." + "A".repeat(500_000)));
});

test("forks record their parent and stay verifiable", () => {
  const lineage = forkLineage(artifact, "Raised the fee to 10 bps");
  const child = investigate({
    claim: artifact.claim,
    rule: artifact.falsificationRule,
    config: { ...artifact.config, fee: 0.001 },
    epsilon: ["fee"],
    nullTwin: false,
    lineage,
    generatedAt: "2026-01-02T00:00:00.000Z",
  });
  assert.equal(child.lineage.parent?.evidenceId, artifact.evidenceId);
  assert.equal(child.lineage.root, artifact.evidenceId);
  assert.equal(child.lineage.depth, 1);
  assert.equal(verifyEvidence(child).ok, true);
  assert.throws(() => forkLineage(artifact, " "));
  const grandchild = forkLineage(child, "again");
  assert.equal(grandchild.root, artifact.evidenceId);
  assert.equal(grandchild.depth, 2);
});

test("badge and card are well-formed SVG with escaped text", () => {
  const badge = badgeSvg(artifact);
  assert.match(badge, /^<svg[^>]+>.*<\/svg>$/s);
  assert.match(badge, new RegExp(artifact.verdict.verdict));
  const card = cardSvg({ ...artifact, claim: "<script>alert(1)</script> & more" });
  assert.ok(!card.includes("<script>"));
  assert.match(card, /&lt;script&gt;/);
  assert.match(card, /width="1200"/);
});
