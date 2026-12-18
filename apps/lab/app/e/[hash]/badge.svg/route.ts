import { badgeSvg, type EvidenceV3 } from "../../../../lib/core";
import { isArtifactHash } from "../../../../lib/evidence-publish";
import { loadEvidence } from "../../../../lib/evidence-store";

export async function GET(_request: Request, context: { params: Promise<{ hash: string }> }) {
  const { hash } = await context.params;
  const body = isArtifactHash(hash) ? await loadEvidence(hash).catch(() => null) : null;
  const svg = body ? badgeSvg(JSON.parse(body) as EvidenceV3) : badgeSvg({ verdict: { verdict: "inconclusive", survivalCount: 0, testedCount: 0 } as EvidenceV3["verdict"], epsilon: null });
  return new Response(svg, { status: body ? 200 : 404, headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": body ? "public, max-age=86400, immutable" : "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "X-Content-Type-Options": "nosniff" } });
}
