import { isArtifactHash } from "../../../../lib/evidence-publish";
import { loadChildren, loadEvidence } from "../../../../lib/evidence-store";

export async function GET(_request: Request, context: { params: Promise<{ hash: string }> }) {
  const { hash } = await context.params;
  if (!isArtifactHash(hash)) return Response.json({ error: "Not an artifact hash." }, { status: 400 });
  try {
    const body = await loadEvidence(hash);
    if (!body) return Response.json({ error: "Not found." }, { status: 404 });
    const children = await loadChildren(hash);
    return new Response(JSON.stringify({ artifact: JSON.parse(body), children }), { headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=60, s-maxage=3600", "X-Content-Type-Options": "nosniff" } });
  } catch {
    return Response.json({ error: "Storage is unavailable." }, { status: 503 });
  }
}
