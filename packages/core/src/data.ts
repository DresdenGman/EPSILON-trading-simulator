import { cspSeries, CSP_MODEL_VERSION } from "./csp.ts";
import { digest } from "./hash.ts";
import { isIsoDate, shiftDays } from "./dates.ts";
import type { Bar, DataProvenance, Series } from "./types.ts";

export const SIGNAL_TIMING = "Signals use information through the prior close (plus any declared lag); positions apply to the next close-to-close return.";
export const WARMUP_DAYS = 45;
export const MAX_SYMBOLS = 8;
export const SYMBOL_PATTERN = /^[A-Z][A-Z0-9.-]{0,9}$/;

/** SHA-256 over canonical {symbol: [[date, close], ...]} — the v3 data fingerprint. */
export function dataFingerprint(series: Series): string {
  return digest(Object.fromEntries(Object.entries(series).map(([symbol, bars]) => [symbol, bars.map((bar) => [bar.date, bar.close])])));
}

export function validateBars(symbol: string, bars: Bar[]): Bar[] {
  const seen = new Set<string>();
  const out: Bar[] = [];
  for (const bar of [...bars].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    if (!isIsoDate(bar.date)) throw new Error(`${symbol}: invalid date ${String(bar.date)}`);
    if (!Number.isFinite(bar.close) || bar.close <= 0) throw new Error(`${symbol}: close on ${bar.date} must be a positive number`);
    if (seen.has(bar.date)) throw new Error(`${symbol}: duplicate bar on ${bar.date}`);
    seen.add(bar.date);
    out.push(bar);
  }
  return out;
}

// ---------- Mode 1: controlled synthetic (CSP-v1) ----------

/** CSP-v1 bars for [from, to]; callers include their own warm-up and shift margins. */
export function syntheticData(symbols: string[], from: string, to: string): { series: Series; provenance: DataProvenance } {
  const series = cspSeries(symbols, from, to);
  return {
    series,
    provenance: {
      mode: "controlled-synthetic",
      source: `EPSILON ${CSP_MODEL_VERSION} controlled synthetic market (deterministic per ticker and date)`,
      adjusted: null,
      symbols,
      fingerprint: dataFingerprint(series),
      timing: SIGNAL_TIMING,
      notes: ["Synthetic bars are a teaching instrument, not market history. Ticker names only seed the generator."],
    },
  };
}

// ---------- Mode 2: user CSV (computed in the browser; never uploaded) ----------

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"' && line[index + 1] === '"') { current += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else current += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") { cells.push(current.trim()); current = ""; }
    else current += char;
  }
  cells.push(current.trim());
  return cells;
}

function normalizeDate(value: string, lineNumber: number): string {
  const trimmed = value.trim();
  if (isIsoDate(trimmed)) return trimmed;
  const slash = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(trimmed);
  const slashDate = slash ? `${slash[1]}-${slash[2].padStart(2, "0")}-${slash[3].padStart(2, "0")}` : "";
  if (isIsoDate(slashDate)) return slashDate;
  const isoTime = /^(\d{4}-\d{2}-\d{2})[T ]/.exec(trimmed);
  if (isoTime && isIsoDate(isoTime[1])) return isoTime[1];
  throw new Error(`CSV row ${lineNumber}: unrecognized date "${value}". Use YYYY-MM-DD.`);
}

export const CSV_MISSING_MARKERS = ["", "null", "nan", "n/a", "-"] as const;
const CSV_MISSING_SET = new Set<string>(CSV_MISSING_MARKERS);
const GROUPED_NUMBER_PATTERN = /^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const PLAIN_NUMBER_PATTERN = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/;

type CsvNumberResult =
  | { kind: "missing" }
  | { kind: "number"; value: number }
  | { kind: "invalid"; raw: string };

function parseCsvNumber(rawValue: string | undefined): CsvNumberResult {
  const raw = (rawValue ?? "").trim();
  if (CSV_MISSING_SET.has(raw.toLowerCase())) return { kind: "missing" };
  if (raw.includes(",")) {
    if (!GROUPED_NUMBER_PATTERN.test(raw)) return { kind: "invalid", raw };
    const value = Number(raw.replaceAll(",", ""));
    return Number.isFinite(value) ? { kind: "number", value } : { kind: "invalid", raw };
  }
  if (!PLAIN_NUMBER_PATTERN.test(raw)) return { kind: "invalid", raw };
  const value = Number(raw);
  return Number.isFinite(value) ? { kind: "number", value } : { kind: "invalid", raw };
}

/**
 * Parse daily bars from CSV. Accepted headers (case-insensitive):
 * date, open, high, low, close, adj close / adj_close / adjclose, volume, and
 * optionally symbol / ticker for multi-symbol files. Only date + close are
 * required; when an adjusted close column exists it is used as `close`.
 *
 * Price and volume cells accept comma thousands separators with valid 3-digit
 * grouping (e.g. "1,002.40"). Rows whose close matches one of
 * `CSV_MISSING_MARKERS` (blank, null, NaN, N/A, -) are skipped and counted in
 * `skippedRows`; any other unreadable numeric value throws with the row number.
 */
export function parseCsv(text: string, fallbackSymbol = "CSV"): { series: Series; adjusted: boolean; skippedRows: number } {
  const rawLines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const lines: Array<{ lineNumber: number; text: string }> = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    if (rawLines[index].trim().length > 0) {
      lines.push({ lineNumber: index + 1, text: rawLines[index] });
    }
  }
  if (lines.length < 2) throw new Error("CSV needs a header row and at least one data row.");
  const header = splitCsvLine(lines[0].text).map((cell) => cell.toLowerCase().replace(/[\s_]+/g, ""));
  const column = (...names: string[]) => header.findIndex((cell) => names.includes(cell));
  const dateIndex = column("date", "timestamp", "time", "day");
  const adjIndex = column("adjclose", "adjustedclose");
  const closeIndex = adjIndex >= 0 ? adjIndex : column("close", "price", "last");
  if (dateIndex < 0 || closeIndex < 0) throw new Error("CSV must contain a date column and a close (or adj close) column.");
  const symbolIndex = column("symbol", "ticker", "code");
  const [openIndex, highIndex, lowIndex, volumeIndex] = [column("open"), column("high"), column("low"), column("volume", "vol")];
  const grouped: Record<string, Bar[]> = {};
  let skippedRows = 0;
  if (lines.length > 200_001) throw new Error("CSV is limited to 200,000 rows.");
  for (const { lineNumber, text: line } of lines.slice(1)) {
    const cells = splitCsvLine(line);
    const symbol = (symbolIndex >= 0 ? cells[symbolIndex] ?? "" : fallbackSymbol).trim().toUpperCase();
    if (!SYMBOL_PATTERN.test(symbol)) throw new Error(`Invalid symbol "${symbol}" in CSV.`);
    const parsedClose = parseCsvNumber(cells[closeIndex]);
    if (parsedClose.kind === "missing") {
      skippedRows += 1;
      continue;
    }
    if (parsedClose.kind === "invalid") {
      throw new Error(`CSV row ${lineNumber}: unreadable close "${parsedClose.raw}".`);
    }
    const close = parsedClose.value;
    const readPrice = (index: number, fieldName: string): number => {
      if (index < 0) return close;
      const parsed = parseCsvNumber(cells[index]);
      if (parsed.kind === "missing") return close;
      if (parsed.kind === "invalid") throw new Error(`CSV row ${lineNumber}: unreadable ${fieldName} "${parsed.raw}".`);
      return parsed.value;
    };
    const readVolume = (): number => {
      if (volumeIndex < 0) return 0;
      const parsed = parseCsvNumber(cells[volumeIndex]);
      if (parsed.kind === "missing") return 0;
      if (parsed.kind === "invalid") throw new Error(`CSV row ${lineNumber}: unreadable volume "${parsed.raw}".`);
      return parsed.value;
    };
    (grouped[symbol] ??= []).push({
      date: normalizeDate(cells[dateIndex] ?? "", lineNumber),
      open: readPrice(openIndex, "open"),
      high: readPrice(highIndex, "high"),
      low: readPrice(lowIndex, "low"),
      close,
      volume: readVolume(),
    });
  }
  const series = Object.fromEntries(Object.entries(grouped).map(([symbol, bars]) => [symbol, validateBars(symbol, bars)]));
  if (!Object.keys(series).length) throw new Error("CSV contained no usable rows.");
  return { series, adjusted: adjIndex >= 0, skippedRows };
}

/** True when the CSV header row has a symbol, ticker or code column. */
export function csvHasSymbolColumn(text: string): boolean {
  const header = text.replace(/^﻿/, "").split(/\r?\n/).find((line) => line.trim().length > 0) ?? "";
  return splitCsvLine(header).some((cell) => ["symbol", "ticker", "code"].includes(cell.toLowerCase().replace(/[\s_]+/g, "")));
}

export function csvProvenance(series: Series, adjusted: boolean, fileName: string): DataProvenance {
  return {
    mode: "user-csv",
    source: `User-supplied CSV (${fileName.slice(0, 80)}), computed locally; bars were not uploaded`,
    adjusted,
    symbols: Object.keys(series),
    fingerprint: dataFingerprint(series),
    timing: SIGNAL_TIMING,
    notes: ["EPSILON cannot verify the origin or adjustment of user-supplied data. Reproduction requires the same file (same fingerprint)."],
  };
}

// ---------- Mode 3: open data packs (content-addressed, rights-gated) ----------

export type DataPackManifest = {
  dataset_id: string;
  name: string;
  source: string;
  license: string;
  license_url: string;
  provenance: string;
  coverage_start: string | null;
  coverage_end: string | null;
  universe_definition: string;
  adjustment_policy: string;
  limitations: string[];
  sha256: string | null;
  approved_for_public_use: boolean;
};

export type DataPack = { manifest: DataPackManifest; series: Record<string, Array<[string, number]>> };

export function packSeries(pack: DataPack): Series {
  return Object.fromEntries(Object.entries(pack.series).map(([symbol, rows]) => [
    symbol,
    validateBars(symbol, rows.map(([date, close]) => ({ date, open: close, high: close, low: close, close, volume: 0 }))),
  ]));
}

/** The pack hash covers the canonical series rows only (the manifest points at it). */
export function packHash(pack: Pick<DataPack, "series">): string {
  return digest(pack.series);
}

/**
 * Open a data pack. The corpus gate from corpus-001 is enforced: a pack is
 * refused unless its manifest is approved for public use and its content hash
 * matches the manifest exactly.
 */
export function openDataPack(pack: DataPack): { series: Series; provenance: DataProvenance } {
  const { manifest } = pack;
  if (!manifest || manifest.approved_for_public_use !== true) throw new Error(`Data pack ${manifest?.dataset_id ?? "(unknown)"} is not approved for public use; the corpus gate refuses it.`);
  if (!manifest.license || manifest.license === "UNAPPROVED") throw new Error("Data pack has no approved license.");
  const actual = packHash(pack);
  if (manifest.sha256 !== actual) throw new Error(`Data pack hash mismatch: manifest ${manifest.sha256 ?? "null"}, content ${actual}.`);
  const series = packSeries(pack);
  return {
    series,
    provenance: {
      mode: "open-pack",
      source: `${manifest.name} (${manifest.dataset_id}) · ${manifest.license}`,
      adjusted: /\b(un|not |no )adjust/i.test(manifest.adjustment_policy) ? false : /adjust/i.test(manifest.adjustment_policy) ? true : null,
      symbols: Object.keys(series),
      fingerprint: dataFingerprint(series),
      timing: SIGNAL_TIMING,
            notes: [
        `Pack content hash ${actual}`,
        `Universe (stated by the pack author, not verified): ${manifest.universe_definition?.trim() || "not stated"}`,
        ...manifest.limitations,
      ],
    },
  };
}

// ---------- Mode 4: server-side provider (adapter contract) ----------

export type ProviderAdapter = {
  name: string;
  adjusted: boolean;
  load: (symbol: string, from: string, to: string) => Promise<Bar[]>;
};

/** Provider bars for [from, to]; callers include their own warm-up and shift margins (see defaultDataRange). */
export async function providerData(adapter: ProviderAdapter, symbols: string[], from: string, to: string): Promise<{ series: Series; provenance: DataProvenance }> {
  const loaded = await Promise.all(symbols.map(async (symbol) => [symbol, validateBars(symbol, await adapter.load(symbol, from, to))] as const));
  const series = Object.fromEntries(loaded);
  return {
    series,
    provenance: {
      mode: "provider",
      source: adapter.name,
      adjusted: adapter.adjusted,
      symbols,
      fingerprint: dataFingerprint(series),
      timing: SIGNAL_TIMING,
      notes: ["Raw licensed bars are not redistributed; independent reproduction needs equivalent source data."],
    },
  };
}

/** Bars from a timestamp/close provider payload (Massive / Polygon style aggregates). */
export function barsFromAggregates(results: Array<{ t: number; o?: number; h?: number; l?: number; c: number; v?: number }>): Bar[] {
  const seen = new Set<string>();
  const bars: Bar[] = [];
  for (let index = 0; index < results.length; index += 1) {
    const bar = results[index];
    if (!Number.isFinite(bar.c) || bar.c <= 0) continue;
    if (!Number.isFinite(bar.t)) throw new Error(`Aggregate row ${index}: invalid timestamp (t).`);
    const parsed = new Date(bar.t);
    if (!Number.isFinite(parsed.getTime())) throw new Error(`Aggregate row ${index}: invalid timestamp (t).`);
    const date = parsed.toISOString().slice(0, 10);
    if (!isIsoDate(date)) throw new Error(`Aggregate row ${index}: invalid date "${date}" from timestamp (t).`);
    if (seen.has(date)) throw new Error(`Aggregate row ${index}: duplicate date ${date}.`);
    const open = bar.o ?? bar.c;
    if (!Number.isFinite(open) || open <= 0) throw new Error(`Aggregate row ${index} (${date}): open must be a positive finite number.`);
    const high = bar.h ?? bar.c;
    if (!Number.isFinite(high) || high <= 0) throw new Error(`Aggregate row ${index} (${date}): high must be a positive finite number.`);
    const low = bar.l ?? bar.c;
    if (!Number.isFinite(low) || low <= 0) throw new Error(`Aggregate row ${index} (${date}): low must be a positive finite number.`);
    if (high < low) throw new Error(`Aggregate row ${index} (${date}): high (${high}) must not be below low (${low}).`);
    if (high < Math.max(open, bar.c)) throw new Error(`Aggregate row ${index} (${date}): high (${high}) must not be below open (${open}) or close (${bar.c}).`);
    if (low > Math.min(open, bar.c)) throw new Error(`Aggregate row ${index} (${date}): low (${low}) must not be above open (${open}) or close (${bar.c}).`);
    const volume = bar.v ?? 0;
    if (!Number.isFinite(volume) || volume < 0) throw new Error(`Aggregate row ${index} (${date}): volume must be a finite, non-negative number.`);
    seen.add(date);
    bars.push({ date, open, high, low, close: bar.c, volume });
  }
  return bars;
}
