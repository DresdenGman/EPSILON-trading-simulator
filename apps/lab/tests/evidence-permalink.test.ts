import assert from "node:assert/strict";
import test from "node:test";
import { encodePortable, generateSigningKey, quickstart, signEvidence, type EvidenceV3 } from "../lib/core.ts";
import { openPortableEvidence, openStoredEvidence } from "../lib/evidence-permalink.ts";

// As a reader receives it: JSON drops the keys that are undefined in memory.
const artifact = JSON.parse(JSON.stringify(quickstart())) as EvidenceV3;
const altered: EvidenceV3 = { ...artifact, verdict: { ...artifact.verdict, verdict: "survives", survivalCount: artifact.verdict.testedCount + 1 } };
const doesNotVerify = { message: "Artifact does not verify: Content does not match its hash." };

function serve(body: unknown, status = 200): typeof fetch {
  return async (input) => {
    assert.equal(input, `/api/evidence/${artifact.artifactHash}`);
    return Response.json(body, { status });
  };
}

void test("/e/view opens a valid unsigned artifact", async () => {
  assert.equal(artifact.signatures, undefined);
  assert.deepEqual(await openPortableEvidence(await encodePortable(artifact)), artifact);
});

void test("/e/view refuses an altered artifact instead of returning it", async () => {
  await assert.rejects(openPortableEvidence(await encodePortable(altered)), doesNotVerify);
});

void test("/e/view checks signatures before it returns an artifact", async () => {
  const signed = await signEvidence(artifact, await generateSigningKey(), "Reader");
  assert.deepEqual(await openPortableEvidence(await encodePortable(signed)), signed);
  const [signature] = signed.signatures ?? [];
  const forged: EvidenceV3 = { ...signed, signatures: [{ ...signature, publicKey: "A".repeat(43) }] };
  await assert.rejects(openPortableEvidence(await encodePortable(forged)), { message: "A signature does not verify against the artifact hash." });
});

void test("/e/<hash> opens a valid unsigned artifact with its forks", async () => {
  const child = { artifact_hash: "a".repeat(64), verdict: "fragile", claim: "A fork", created_at: "2026-01-01T00:00:00.000Z" };
  assert.deepEqual(await openStoredEvidence(artifact.artifactHash, serve({ artifact, children: [child] })), { artifact, children: [child] });
});

void test("/e/<hash> refuses an altered artifact that keeps the hash in the address", async () => {
  await assert.rejects(openStoredEvidence(artifact.artifactHash, serve({ artifact: altered, children: [] })), doesNotVerify);
});

void test("/e/<hash> refuses a valid artifact stored under another hash", async () => {
  const other = quickstart("2026-01-02T00:00:00.000Z");
  assert.notEqual(other.artifactHash, artifact.artifactHash);
  await assert.rejects(openStoredEvidence(artifact.artifactHash, serve({ artifact: other, children: [] })), { message: "The stored artifact does not carry the hash in this address." });
});

void test("/e/<hash> passes on the server's error", async () => {
  await assert.rejects(openStoredEvidence(artifact.artifactHash, serve({ error: "Storage is unavailable." }, 503)), { message: "Storage is unavailable." });
});
