// Run with node scripts/check-page-metadata.mjs after npm run build.
import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";

const server = await unstable_dev("dist/server/index.js", {
  config: "dist/server/wrangler.json",
  local: true,
  port: 0,
  inspectorPort: 0,
  persist: false,
  experimental: { disableExperimentalWarning: true },
});

try {
  const titles = new Set();
  for (const path of ["/", "/lab", "/classroom", "/impact", "/crisis", "/vault", "/status", "/court"]) {
    const response = await server.fetch(path);
    assert.equal(response.status, 200, path);
    const html = await response.text();
    // The crisis chart has an SVG title of its own.
    const head = html.split("</head>")[0];
    const titlesOnPage = [...head.matchAll(/<title>([^<]+)<\/title>/g)];
    assert.equal(titlesOnPage.length, 1, path);
    const title = titlesOnPage[0][1];
    assert.ok(!titles.has(title), `${path} repeats the title "${title}"`);
    titles.add(title);
    const links = [...head.matchAll(/<link\b[^>]*rel="canonical"[^>]*>/g)];
    assert.equal(links.length, 1, path);
    const canonical = links[0][0].match(/href="([^"]+)"/)?.[1];
    assert.equal(new URL(canonical).href, new URL(path, "https://epsilonfield.space").href, path);
    console.log(path, title, canonical);
  }
} finally {
  await server.stop();
}
