import assert from "node:assert/strict";
import { Resvg } from "@resvg/resvg-wasm";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { cardSvg, quickstart } from "../lib/core.ts";
import { cachedEvidenceCardResponse, evidenceCardPngResponse, renderCardPng } from "../lib/evidence-card-png.ts";

const wasm = await readFile(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")));
const fonts = await Promise.all(["DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "DejaVuSansMono.ttf"].map(
  (name) => readFile(new URL(`../node_modules/dejavu-fonts-ttf/ttf/${name}`, import.meta.url)),
));
const artifact = quickstart();

function pngSize(png: Uint8Array): [number, number] {
  const bytes = Buffer.from(png);
  assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(bytes.toString("ascii", 12, 16), "IHDR");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

void test("PNG responses reject malformed or unknown hashes without rendering", async () => {
  let loads = 0;
  const load = async () => { loads++; return null; };
  const render = async () => { throw new Error("Unexpected render"); };
  assert.equal((await evidenceCardPngResponse("../bad", load, render)).status, 404);
  assert.equal(loads, 0);
  assert.equal((await evidenceCardPngResponse("a".repeat(64), load, render)).status, 404);
  assert.equal(loads, 1);
  assert.equal((await evidenceCardPngResponse("a".repeat(64), async () => { throw new Error("Unavailable"); }, render)).status, 404);
});

void test("PNG response renders the same evidence card and sets immutable image headers", async () => {
  const response = await evidenceCardPngResponse(
    artifact.artifactHash,
    async () => JSON.stringify(artifact),
    (svg) => {
      assert.equal(svg, cardSvg(artifact));
      return renderCardPng(svg, wasm, fonts);
    },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.equal(response.headers.get("cache-control"), "public, max-age=31536000, immutable");
  const png = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual(pngSize(png), [1200, 630]);
  const example = await readFile(new URL("./fixtures/evidence-card.png", import.meta.url));
  assert.deepEqual(Buffer.from(png), example);
});

void test("bundled fonts render card text and its evidence symbols", async () => {
  const svg = cardSvg({ ...artifact, claim: "Synthetic card ε · × …" });
  const withoutText = svg.replace(/<text\b[^>]*>[\s\S]*?<\/text>/g, "");
  const withFonts = await renderCardPng(svg, wasm, fonts);
  const withoutGlyphs = await renderCardPng(withoutText, wasm, fonts);
  assert.notDeepEqual(withFonts, withoutGlyphs);
  const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="40"><rect width="100" height="40" fill="black"/></svg>';
  const blankPng = await renderCardPng(blank, wasm, fonts);
  for (const glyph of ["ε", "·", "×", "…"]) {
    const text = blank.replace("</svg>", `<text x="5" y="28" font-family="DejaVu Sans" font-size="24" fill="white">${glyph}</text></svg>`);
    assert.notDeepEqual(await renderCardPng(text, wasm, fonts), blankPng, `Missing glyph ${glyph}`);
  }
});

void test("wide headings stay within the social card", async () => {
  const examples = [artifact.claim, "W".repeat(48), "M".repeat(90)];
  for (const claim of examples) {
    const svg = cardSvg({ ...artifact, claim });
    // Initialize the renderer before using its bounding-box API.
    await renderCardPng(svg, wasm, fonts);
    for (const [text] of svg.matchAll(/<text\b[^>]*font-weight="600"[^>]*>[\s\S]*?<\/text>/g)) {
      const renderer = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">${text}</svg>`, {
        font: { fontBuffers: fonts, defaultFontFamily: "DejaVu Sans", sansSerifFamily: "DejaVu Sans" },
      });
      const bounds = renderer.getBBox();
      try {
        if (bounds) assert.ok(bounds.x + bounds.width <= 1122, `Heading clipped for ${claim}`);
      } finally {
        bounds?.free();
        renderer.free();
      }
    }
  }
});

void test("immutable cards share a cache key and cache failures still render", async () => {
  const hash = "a".repeat(64);
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: Request) => entries.get(key.url)?.clone(),
    put: async (key: Request, response: Response) => { entries.set(key.url, response); },
  };
  let renders = 0;
  const respond = async () => { renders++; return new Response("png"); };
  const first = await cachedEvidenceCardResponse(new Request(`https://example.com/e/${hash}/card.png?a=1`), hash, cache, respond);
  const second = await cachedEvidenceCardResponse(new Request(`https://example.com/e/${hash}/card.png?a=2`), hash, cache, respond);
  assert.equal(await first.text(), "png");
  assert.equal(await second.text(), "png");
  assert.equal(renders, 1);

  const broken = {
    match: async () => { throw new Error("Unavailable"); },
    put: async () => { throw new Error("Unavailable"); },
  };
  assert.equal(await (await cachedEvidenceCardResponse(new Request("https://example.com"), hash, broken, respond)).text(), "png");
  assert.equal(renders, 2);
  await cachedEvidenceCardResponse(new Request("https://example.com"), "b".repeat(64), cache, async () => new Response(null, { status: 404 }));
  assert.equal(entries.size, 1);
});

void test("cached responses can be decorated by the server framework", async () => {
  const immutable = await fetch("data:text/plain,png");
  assert.throws(() => immutable.headers.set("X-Test", "before"));
  const cache = { match: async () => immutable, put: async () => {} };
  const response = await cachedEvidenceCardResponse(new Request("https://example.com"), "a".repeat(64), cache, async () => {
    throw new Error("Unexpected render");
  });
  response.headers.set("X-Test", "after");
  assert.equal(await response.text(), "png");
});
