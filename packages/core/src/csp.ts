import { sha256, utf8 } from "./hash.ts";
import { PyRandom } from "./pyrandom.ts";
import { fromTime, isWeekday, toTime } from "./dates.ts";
import type { Bar, Series } from "./types.ts";

// CSP-v1: EPSILON's controlled synthetic market, ported from
// archive/data/stock_data_manager.py (_generate_controlled_history).
// Every bar is a deterministic function of (ticker, date). The path is
// continuous from the 2020-01-01 anchor; weekends are skipped; there are no
// holidays. It is a teaching instrument, never market history.

export const CSP_MODEL_VERSION = "CSP-v1";
export const CSP_ANCHOR = "2020-01-01";
const DAY = 86_400_000;

/** int.from_bytes(sha256(code)[:8], "big") as a BigInt. */
export function stableCodeValue(code: string): bigint {
  const digest = sha256(utf8(code));
  let value = 0n;
  for (let index = 0; index < 8; index += 1) value = (value << 8n) | BigInt(digest[index]);
  return value;
}

/** CPython round(x, 2): correctly rounded, ties to even on the exact binary value. */
export function pyRound2(x: number): number {
  if (!Number.isFinite(x)) return x;
  const exact = Math.abs(x).toFixed(100);
  const dot = exact.indexOf(".");
  const tail = exact.slice(dot + 3);
  if (tail[0] === "5" && /^50*$/.test(tail)) {
    const truncated = Number(exact.slice(0, dot + 3));
    const cents = Math.round(truncated * 100);
    const rounded = (cents % 2 === 0 ? cents : cents + 1) / 100;
    return Math.sign(x) * rounded;
  }
  return Number(x.toFixed(2));
}

type CspState = { lastDate: string; close: number; bars: Bar[] };
const memo = new Map<string, CspState>();
const MEMO_LIMIT = 64;

function constants(code: string) {
  const stable = stableCodeValue(code);
  return {
    basePrice: 50 + Number(stable % 250n),
    drift: (Number(stable % 900n) - 450) / 10_000_000,
    baseVolume: 1_000_000 + Number(stable % 500_000n),
  };
}

function extend(code: string, state: CspState, end: string) {
  const { drift, baseVolume } = constants(code);
  let close = state.close;
  for (let time = toTime(state.lastDate) + DAY; time <= toTime(end); time += DAY) {
    const date = fromTime(time);
    if (!isWeekday(date)) continue;
    const gap = new PyRandom(`${CSP_MODEL_VERSION}:${code}:${date}:gap`);
    const ret = new PyRandom(`${CSP_MODEL_VERSION}:${code}:${date}:return`);
    const range = new PyRandom(`${CSP_MODEL_VERSION}:${code}:${date}:range`);
    const volume = new PyRandom(`${CSP_MODEL_VERSION}:${code}:${date}:volume`);
    const open = close * Math.exp(gap.uniform(-0.003, 0.003));
    const dailyReturn = drift + ret.uniform(-0.018, 0.018);
    const next = open * Math.exp(dailyReturn);
    const spread = Math.max(open, next) * range.uniform(0.002, 0.012);
    const high = Math.max(open, next) + spread;
    const low = Math.max(0.01, Math.min(open, next) - spread);
    state.bars.push({
      date,
      open: pyRound2(open),
      high: pyRound2(high),
      low: pyRound2(low),
      close: pyRound2(next),
      volume: Math.trunc(baseVolume * volume.uniform(0.75, 1.25)),
    });
    close = next;
  }
  state.close = close;
  if (toTime(end) > toTime(state.lastDate)) state.lastDate = end;
}

/** CSP-v1 bars for `code` on weekdays in [start, end] (inclusive). */
export function cspHistory(code: string, start: string, end: string): Bar[] {
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(code)) throw new Error(`Invalid ticker for CSP-v1: ${code}`);
  if (toTime(end) < toTime(CSP_ANCHOR)) return [];
  let state = memo.get(code);
  if (!state) {
    state = { lastDate: fromTime(toTime(CSP_ANCHOR) - DAY), close: constants(code).basePrice, bars: [] };
    if (memo.size >= MEMO_LIMIT) memo.delete(memo.keys().next().value as string);
    memo.set(code, state);
  }
  if (toTime(end) > toTime(state.lastDate)) extend(code, state, end);
  const from = toTime(start);
  const to = toTime(end);
  return state.bars.filter((bar) => {
    const time = toTime(bar.date);
    return time >= from && time <= to;
  });
}

export function cspSeries(symbols: string[], start: string, end: string): Series {
  return Object.fromEntries(symbols.map((symbol) => [symbol, cspHistory(symbol, start, end)]));
}
