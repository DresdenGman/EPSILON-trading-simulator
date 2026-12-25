// Cloudflare bundles the compiled Wasm module and the fonts with the server.
// The font license is in public/licenses/DejaVu-LICENSE.txt.
import wasm from "@resvg/resvg-wasm/index_bg.wasm?module";
import regular from "dejavu-fonts-ttf/ttf/DejaVuSans.ttf?inline";
import bold from "dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?inline";
import mono from "dejavu-fonts-ttf/ttf/DejaVuSansMono.ttf?inline";
import { renderCardPng } from "./evidence-card-png.ts";

let fonts: Uint8Array[] | undefined;
function decodeFont(dataUrl: string): Uint8Array {
  const encoded = dataUrl.slice(dataUrl.indexOf(",") + 1);
  return Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
}

export function renderWorkerCardPng(svg: string): Promise<Uint8Array> {
  fonts ??= [regular, bold, mono].map(decodeFont);
  return renderCardPng(svg, wasm, fonts);
}
