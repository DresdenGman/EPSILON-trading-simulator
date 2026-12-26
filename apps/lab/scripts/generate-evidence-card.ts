// Regenerate the synthetic example used to review PNG card rendering.
import { readFile, writeFile } from "node:fs/promises";
import { cardSvg, quickstart } from "../lib/core.ts";
import { renderCardPng } from "../lib/evidence-card-png.ts";

const wasm = await readFile(new URL(import.meta.resolve("@resvg/resvg-wasm/index_bg.wasm")));
const fonts = await Promise.all(["DejaVuSans.ttf", "DejaVuSans-Bold.ttf", "DejaVuSansMono.ttf"].map(
  (name) => readFile(new URL(`../node_modules/dejavu-fonts-ttf/ttf/${name}`, import.meta.url)),
));
const png = await renderCardPng(cardSvg(quickstart()), wasm, fonts);
await writeFile(new URL("../tests/fixtures/evidence-card.png", import.meta.url), png);
