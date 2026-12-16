import type { Bar, Series } from "../src/types.ts";
import { calendar, isWeekday } from "../src/dates.ts";

/** A deterministic price path from a list of daily returns, on weekdays from `start`. */
export function barsFrom(start: string, returns: number[], first = 100): Bar[] {
  const dates = calendar(start, "2030-12-31").filter(isWeekday).slice(0, returns.length + 1);
  let close = first;
  return dates.map((date, index) => {
    if (index > 0) close *= 1 + returns[index - 1];
    return { date, open: close, high: close, low: close, close, volume: 1000 };
  });
}

export function trendSeries(symbols: string[], start: string, days: number, drift = 0.002, wiggle = 0.01): Series {
  return Object.fromEntries(symbols.map((symbol, k) => [symbol, barsFrom(start, Array.from({ length: days }, (_, i) => drift + wiggle * Math.sin(i * 0.7 + k)))]));
}
