const DAY = 86_400_000;
const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !ISO.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function toTime(date: string): number {
  if (!isIsoDate(date)) throw new Error(`Invalid ISO date: ${date}`);
  return Date.parse(`${date}T00:00:00Z`);
}

export function fromTime(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

export function shiftDays(date: string, days: number): string {
  return fromTime(toTime(date) + days * DAY);
}

export function daysBetween(start: string, end: string): number {
  return Math.round((toTime(end) - toTime(start)) / DAY);
}

export function isWeekday(date: string): boolean {
  const day = new Date(toTime(date)).getUTCDay();
  return day !== 0 && day !== 6;
}

/** Inclusive list of calendar dates. */
export function calendar(start: string, end: string): string[] {
  const out: string[] = [];
  for (let time = toTime(start); time <= toTime(end); time += DAY) out.push(fromTime(time));
  return out;
}
