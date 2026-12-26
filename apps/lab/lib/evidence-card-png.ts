// PNG rendering is kept separate from Cloudflare bindings so the route can be
// tested with the same renderer and fonts in Node.
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import { cardSvg, type EvidenceV3 } from "./core.ts";
import { isArtifactHash } from "./evidence-publish.ts";

let initialization: Promise<void> | undefined;

export async function renderCardPng(
  svg: string,
  wasm: WebAssembly.Module | Uint8Array,
  fonts: Uint8Array[],
): Promise<Uint8Array> {
  // Multiple requests can arrive while the module is initializing.
  initialization ??= initWasm(wasm).catch((error: unknown) => {
    initialization = undefined;
    throw error;
  });
  await initialization;
  const renderer = new Resvg(svg, {
    font: {
      fontBuffers: fonts,
      defaultFontFamily: "DejaVu Sans",
      sansSerifFamily: "DejaVu Sans",
      monospaceFamily: "DejaVu Sans Mono",
    },
  });
  try {
    const image = renderer.render();
    try {
      return image.asPng();
    } finally {
      image.free();
    }
  } finally {
    renderer.free();
  }
}

export async function evidenceCardPngResponse(
  hash: string,
  load: (hash: string) => Promise<string | null>,
  render: (svg: string) => Promise<Uint8Array>,
): Promise<Response> {
  const body = isArtifactHash(hash) ? await load(hash).catch(() => null) : null;
  if (!body) return new Response("Not found", { status: 404 });
  const svg = cardSvg(JSON.parse(body) as EvidenceV3);
  const png = await render(svg);
  return new Response(new Uint8Array(png), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

type CardCache = {
  match: (key: Request) => Promise<Response | undefined>;
  put: (key: Request, response: Response) => Promise<void>;
};

export async function cachedEvidenceCardResponse(
  request: Request,
  hash: string,
  cache: CardCache,
  respond: () => Promise<Response>,
): Promise<Response> {
  // Ignore query strings so equivalent links share the immutable card.
  const key = new Request(new URL(`/e/${hash}/card.png`, request.url));
  try {
    const cached = await cache.match(key);
    if (cached) {
      // Cached responses have immutable headers, while the framework adds its
      // own response headers after the route returns.
      return new Response(cached.body, { status: cached.status, statusText: cached.statusText, headers: cached.headers });
    }
  } catch {
    // Rendering still works when the edge cache is unavailable.
  }
  const response = await respond();
  if (response.ok) {
    try {
      await cache.put(key, response.clone());
    } catch {
      // A cache failure must not prevent delivery of the card.
    }
  }
  return response;
}
