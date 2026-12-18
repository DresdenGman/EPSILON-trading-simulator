import { cardSvg, type EvidenceV3 } from "../../../../lib/core";
import { isArtifactHash } from "../../../../lib/evidence-publish";
import { loadEvidence } from "../../../../lib/evidence-store";

export async function GET(_request: Request, context: { params: Promise<{ hash: string }> }) {
  const { hash } = await context.params;
  const body = isArtifactHash(hash) ? await loadEvidence(hash).catch(() => null) : null;
  if (!body) return new Response("Not found", { status: 404 });
  return new Response(cardSvg(JSON.parse(body) as EvidenceV3), { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=86400, immutable", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff" } });
}
