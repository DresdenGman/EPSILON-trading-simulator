// Opening the artifact behind /e/<hash> and /e/view. Both return an artifact
// only after its hashes and signatures were checked here, so a page that renders
// what they return never shows the verdict of altered content.
import { decodePortable, type EvidenceV3 } from "./core.ts";
import { checkPublishable } from "./evidence-publish.ts";

export type EvidenceChild = { artifact_hash: string; verdict: string; claim: string; created_at: string };

async function verified(value: unknown): Promise<EvidenceV3> {
  const check = await checkPublishable(value);
  if (!check.ok) throw new Error(check.error);
  return check.artifact;
}

/** /e/<hash>: fetch the stored artifact, verify it, and check it is the one in the address. */
export async function openStoredEvidence(hash: string, fetcher: typeof fetch = fetch): Promise<{ artifact: EvidenceV3; children: EvidenceChild[] }> {
  const response = await fetcher(`/api/evidence/${hash}`);
  const payload = await response.json() as { artifact?: unknown; children?: EvidenceChild[]; error?: string };
  if (!response.ok || !payload.artifact) throw new Error(payload.error ?? "Not found.");
  const artifact = await verified(payload.artifact);
  if (artifact.artifactHash !== hash) throw new Error("The stored artifact does not carry the hash in this address.");
  return { artifact, children: payload.children ?? [] };
}

/** /e/view#e3.…: decode the artifact in the link and verify it. */
export async function openPortableEvidence(fragment: string): Promise<EvidenceV3> {
  return verified(await decodePortable(fragment));
}
