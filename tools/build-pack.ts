#!/usr/bin/env node
// Build a content-addressed EPSILON data pack from date,close CSV files:
//   node tools/build-pack.ts --manifest manifest.json --out pack.json AAA=path/a.csv BBB=path/b.csv

import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { openDataPack, packHash, SYMBOL_PATTERN, validateBars, type Bar, type DataPack, type DataPackManifest } from "../packages/core/src/index.ts";

const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const compareCodeUnits = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const stripBom = (text: string) => text.replace(/^\uFEFF/, "");

function sortKeys(record: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(record).sort(compareCodeUnits).map((key) => [key, record[key]]));
}

function parseCsvInput(arg: string): { symbol: string; file: string } {
  const eq = arg.indexOf("=");
  if (eq <= 0 || eq === arg.length - 1) {
    throw new Error(`invalid CSV argument "${arg}" (expected SYMBOL=path.csv)`);
  }
  const symbol = arg.slice(0, eq).trim().toUpperCase();
  const file = arg.slice(eq + 1);
  if (!SYMBOL_PATTERN.test(symbol)) {
    throw new Error(`invalid symbol "${symbol}" in "${arg}"`);
  }
  return { symbol, file };
}

function parseBarsCsv(file: string, symbol: string): Array<[string, number]> {
  const rawLines = stripBom(readFileSync(file, "utf8")).split(/\r?\n/);
  const lines: Array<{ lineNumber: number; text: string }> = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    if (rawLines[index].trim().length > 0) {
      lines.push({ lineNumber: index + 1, text: rawLines[index] });
    }
  }
  if (lines.length === 0) throw new Error(`${file}: line 1: file is empty`);
  const header = lines[0];
  const headerCells = header.text.split(",").map((cell) => cell.trim().toLowerCase());
  if (headerCells.length !== 2 || headerCells[0] !== "date" || headerCells[1] !== "close") {
    throw new Error(`${file}: line ${header.lineNumber}: expected header "date,close", got "${header.text}"`);
  }
  if (lines.length < 2) throw new Error(`${file}: line ${header.lineNumber}: CSV has no data rows`);

  const bars: Bar[] = [];
  for (const { lineNumber, text } of lines.slice(1)) {
    const cells = text.split(",");
    if (cells.length !== 2) {
      throw new Error(`${file}: line ${lineNumber}: malformed row (expected 2 columns, got ${cells.length})`);
    }
    const date = cells[0].trim();
    const rawClose = cells[1].trim();
    if (!date) throw new Error(`${file}: line ${lineNumber}: malformed row (missing date)`);
    if (!NUMBER.test(rawClose)) throw new Error(`${file}: line ${lineNumber}: malformed close "${rawClose}"`);
    const close = Number(rawClose);
    if (!Number.isFinite(close)) throw new Error(`${file}: line ${lineNumber}: malformed close "${rawClose}"`);
    bars.push({ date, open: close, high: close, low: close, close, volume: 0 });
  }

  return validateBars(symbol, bars).map((bar) => [bar.date, bar.close]);
}

function readManifest(file: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(stripBom(readFileSync(file, "utf8")));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${file}: manifest must be a JSON object`);
  }
  return parsed as Record<string, unknown>;
}

function main(): void {
  const { values, positionals } = parseArgs({
    options: { manifest: { type: "string" }, out: { type: "string" } },
    allowPositionals: true,
  });
  if (!values.manifest) throw new Error("missing --manifest <file>");
  if (!values.out) throw new Error("missing --out <file>");
  if (positionals.length === 0) throw new Error("expected at least one SYMBOL=path.csv argument");

  const inputs = positionals.map(parseCsvInput);
  const seenSymbols = new Set<string>();
  for (const { symbol } of inputs) {
    if (seenSymbols.has(symbol)) throw new Error(`duplicate symbol "${symbol}"`);
    seenSymbols.add(symbol);
  }
  inputs.sort((a, b) => compareCodeUnits(a.symbol, b.symbol));

  const series = Object.fromEntries(inputs.map(({ symbol, file }) => [symbol, parseBarsCsv(file, symbol)]));
  const manifestInput = readManifest(values.manifest);
  const sha256 = packHash({ series });
  const manifest = sortKeys({ ...manifestInput, sha256 }) as unknown as DataPackManifest;
  const pack: DataPack = { manifest, series };

  // packHash covers only series, so flipping approved_for_public_use on the
  // check copy lets openDataPack run all other gates without breaking the hash.
  const unapproved = manifest.approved_for_public_use === false;
  openDataPack(unapproved ? { manifest: { ...manifest, approved_for_public_use: true }, series } : pack);

  writeFileSync(values.out, JSON.stringify(pack, null, 2) + "\n");
  if (unapproved) {
    console.error(`warning: data pack ${manifest.dataset_id ?? "(unknown)"} has approved_for_public_use: false; openDataPack will refuse it`);
  }
}

try {
  main();
} catch (error) {
  const message = (error instanceof Error ? error.message : String(error)).replace(/[\r\n]+/g, " ");
  console.error(`error: ${message}`);
  process.exitCode = 1;
}
