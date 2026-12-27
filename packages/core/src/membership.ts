import { SYMBOL_PATTERN } from "./data.ts";
import { isIsoDate } from "./dates.ts";

export type MembershipAction = "in" | "out";

export type MembershipEvent = {
  date: string;
  symbol: string;
  action: MembershipAction;
};

function compareEvents(a: MembershipEvent, b: MembershipEvent): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0;
}

export function parseMembershipCsv(text: string): MembershipEvent[] {
  const rawLines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const lines: Array<{ lineNumber: number; text: string }> = [];
  for (let index = 0; index < rawLines.length; index += 1) {
    if (rawLines[index].trim().length > 0) {
      lines.push({ lineNumber: index + 1, text: rawLines[index] });
    }
  }
  if (lines.length === 0) throw new Error("Membership CSV needs a header row (date,symbol,action).");
  const header = lines[0].text.split(",").map((cell) => cell.trim().toLowerCase());
  if (header.length !== 3 || header[0] !== "date" || header[1] !== "symbol" || header[2] !== "action") {
    throw new Error(`Membership CSV line ${lines[0].lineNumber}: header must be date,symbol,action.`);
  }
  const seen = new Set<string>();
  const entries: Array<{ lineNumber: number; event: MembershipEvent }> = [];
  for (const { lineNumber, text: line } of lines.slice(1)) {
    const cells = line.split(",").map((cell) => cell.trim());
    if (cells.length !== 3) {
      throw new Error(`Membership CSV line ${lineNumber}: expected 3 columns (date,symbol,action).`);
    }
    const [date, symbol, action] = cells;
    if (!isIsoDate(date)) throw new Error(`Membership CSV line ${lineNumber}: invalid date "${date}".`);
    if (!SYMBOL_PATTERN.test(symbol)) throw new Error(`Membership CSV line ${lineNumber}: invalid symbol "${symbol}".`);
    if (action !== "in" && action !== "out") {
      throw new Error(`Membership CSV line ${lineNumber}: invalid action "${action}" (expected "in" or "out").`);
    }
    const key = `${date}\0${symbol}`;
    if (seen.has(key)) throw new Error(`Membership CSV line ${lineNumber}: duplicate event for ${symbol} on ${date}.`);
    seen.add(key);
    entries.push({ lineNumber, event: { date, symbol, action } });
  }
  entries.sort((a, b) => compareEvents(a.event, b.event));
  const active = new Set<string>();
  for (const { lineNumber, event } of entries) {
    if (event.action === "in") {
      active.add(event.symbol);
    } else if (!active.delete(event.symbol)) {
      throw new Error(`Membership CSV line ${lineNumber}: cannot remove ${event.symbol} on ${event.date} (symbol is not a member).`);
    }
  }
  return entries.map((entry) => entry.event);
}

export function membersAsOf(events: readonly MembershipEvent[], asOf: string): string[] {
  if (!isIsoDate(asOf)) throw new Error(`Invalid as-of date "${asOf}".`);
  const sorted = events.filter((event) => event.date <= asOf).sort(compareEvents);
  const seen = new Set<string>();
  const members = new Set<string>();
  for (const event of sorted) {
    const key = `${event.date}\0${event.symbol}`;
    if (seen.has(key)) throw new Error(`Duplicate membership event for ${event.symbol} on ${event.date}.`);
    seen.add(key);
    if (event.action === "in") {
      members.add(event.symbol);
    } else if (!members.delete(event.symbol)) {
      throw new Error(`Cannot remove ${event.symbol} on ${event.date}: symbol is not a member.`);
    }
  }
  return [...members].sort();
}
