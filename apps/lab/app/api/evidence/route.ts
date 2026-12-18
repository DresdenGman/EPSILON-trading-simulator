import { checkPublishable, MAX_PUBLISH_BYTES } from "../../../lib/evidence-publish";
import { storeEvidence } from "../../../lib/evidence-store";
import { readBoundedJson, RequestBodyError } from "../../../lib/http";
import { checkRateLimit } from "../../../lib/rate-limit";

function reply(body: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers } });
}

/** Publish a verified v3 artifact to a permanent, content-addressed URL. */
export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return reply({ error: "Content-Type must be application/json." }, 415);
  const limit = checkRateLimit(request, "evidence-publish", 10);
  if (limit.limited) return reply({ error: "Publishing limit reached. Try again shortly." }, 429, { "Retry-After": String(limit.retryAfter) });
  let body: unknown;
  try { body = await readBoundedJson<unknown>(request, MAX_PUBLISH_BYTES); }
  catch (error) { return reply({ error: error instanceof RequestBodyError ? error.message : "Invalid JSON." }, error instanceof RequestBodyError ? error.status : 400); }
  const check = await checkPublishable(body);
  if (!check.ok) return reply({ error: check.error }, check.status);
  try {
    const { created } = await storeEvidence(check.artifact, JSON.stringify(check.artifact));
    return reply({ url: `/e/${check.artifact.artifactHash}`, artifactHash: check.artifact.artifactHash, created }, created ? 201 : 200);
  } catch {
    return reply({ error: "Storage is unavailable." }, 503);
  }
}
