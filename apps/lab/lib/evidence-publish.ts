// Server-side checks for publishing an artifact to a permalink. Pure functions
// (no Cloudflare bindings) so they are unit-tested.
import { verifyEvidence, verifySignature, type EvidenceV3 } from "./core.ts";

export const MAX_PUBLISH_BYTES = 1_500_000;
const HASH = /^[0-9a-f]{64}$/;

export function isArtifactHash(value: unknown): value is string {
  return typeof value === "string" && HASH.test(value);
}

export type PublishCheck = { ok: true; artifact: EvidenceV3; signatures: number } | { ok: false; status: number; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export async function checkPublishable(value: unknown): Promise<PublishCheck> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false, status: 400, error: "Body must be an evidence artifact." };
  const verification = verifyEvidence(value);
  if (!verification.ok) return { ok: false, status: 422, error: `Artifact does not verify: ${(verification.reason ?? "hash mismatch").replace(/\.$/, "")}.` };
  const artifact = value as EvidenceV3;
  const signatures = artifact.signatures ?? [];
  if (!Array.isArray(signatures) || signatures.length > 8) return { ok: false, status: 422, error: "At most 8 signatures are accepted." };
  for (const signature of signatures) {
    if (signature?.algorithm !== "Ed25519" || !(await verifySignature(artifact.artifactHash, signature))) return { ok: false, status: 422, error: "A signature does not verify against the artifact hash." };
  }
  if (typeof artifact.claim !== "string") return { ok: false, status: 422, error: "Artifact claim is missing or invalid." };
  if (!isRecord(artifact.data) || typeof artifact.data.mode !== "string") return { ok: false, status: 422, error: "Artifact data is missing or invalid." };
  if (!isRecord(artifact.verdict) || typeof artifact.verdict.verdict !== "string") return { ok: false, status: 422, error: "Artifact verdict is missing or invalid." };
  if (!isRecord(artifact.lineage)) return { ok: false, status: 422, error: "Artifact lineage is missing or invalid." };
  if (artifact.lineage.parent && !isArtifactHash(artifact.lineage.parent.artifactHash)) return { ok: false, status: 422, error: "Lineage parent hash is malformed." };
  return { ok: true, artifact, signatures: signatures.length };
}
