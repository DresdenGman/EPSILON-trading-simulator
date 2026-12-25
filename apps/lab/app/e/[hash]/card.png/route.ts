import { evidenceCardPngResponse, cachedEvidenceCardResponse } from "../../../../lib/evidence-card-png";
import { renderWorkerCardPng } from "../../../../lib/evidence-card-worker";
import { loadEvidence } from "../../../../lib/evidence-store";
import { isArtifactHash } from "../../../../lib/evidence-publish";

export async function GET(request: Request, context: { params: Promise<{ hash: string }> }) {
  const { hash } = await context.params;
  const respond = () => evidenceCardPngResponse(hash, loadEvidence, renderWorkerCardPng);
  if (!isArtifactHash(hash)) return respond();
  const edgeCache = typeof caches === "undefined" ? undefined : (caches as CacheStorage & { default?: Cache }).default;
  return edgeCache ? cachedEvidenceCardResponse(request, hash, edgeCache, respond) : respond();
}
