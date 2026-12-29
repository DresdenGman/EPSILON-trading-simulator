import assert from "node:assert/strict";
import { test } from "node:test";
import { calendar, daysBetween, fromTime, isIsoDate, isWeekday, shiftDays, toTime } from "../src/dates.ts";

test("isIsoDate accepts valid calendar dates including leap days and rejects invalid input", () => {
  for (const valid of ["2000-02-29", "2024-02-29", "2025-12-31", "2026-01-01", "1970-01-01"]) {
    assert.equal(isIsoDate(valid), true, `expected valid: ${valid}`);
  }

  for (const invalid of [
    "1900-02-29",
    "2023-02-29",
    "2026-04-31",
    "2026-13-01",
    "2026-00-01",
    "2026-01-00",
    "2026-1-01",
    "2026-01-1",
    "2026-01-01T00:00:00Z",
    " 2026-01-01",
    "2026-01-01 ",
    "",
    null,
    undefined,
    20260101,
    {},
  ]) {
    assert.equal(isIsoDate(invalid), false, `expected invalid: ${String(invalid)}`);
  }
});

test("toTime and fromTime round-trip UTC midnight and reject invalid dates", () => {
  assert.equal(toTime("1970-01-01"), 0);
  assert.equal(fromTime(0), "1970-01-01");
  for (const date of ["2000-02-29", "2024-02-29", "2026-06-15"]) {
    assert.equal(fromTime(toTime(date)), date);
  }
  assert.throws(() => toTime("2023-02-29"), /Invalid ISO date: 2023-02-29/);
  assert.throws(() => toTime("not-a-date"), /Invalid ISO date: not-a-date/);
});

test("shiftDays moves across months, years, and leap days", () => {
  assert.equal(shiftDays("2026-06-15", 0), "2026-06-15");
  assert.equal(shiftDays("2024-02-28", 1), "2024-02-29");
  assert.equal(shiftDays("2024-02-29", 1), "2024-03-01");
  assert.equal(shiftDays("2023-02-28", 1), "2023-03-01");
  assert.equal(shiftDays("2026-01-01", -1), "2025-12-31");
  assert.equal(shiftDays("2025-12-31", 1), "2026-01-01");
  assert.throws(() => shiftDays("2026-13-01", 1), /Invalid ISO date/);
});

test("daysBetween returns signed day counts including leap years", () => {
  assert.equal(daysBetween("2026-01-01", "2026-01-01"), 0);
  assert.equal(daysBetween("2026-01-01", "2026-01-10"), 9);
  assert.equal(daysBetween("2026-01-10", "2026-01-01"), -9);
  assert.equal(daysBetween("2023-01-01", "2024-01-01"), 365);
  assert.equal(daysBetween("2024-01-01", "2025-01-01"), 366);
});

test("isWeekday classifies Monday through Friday as weekdays and Saturday/Sunday as weekends", () => {
  // 2026-01-05 is Monday, 2026-01-11 is Sunday.
  assert.deepEqual(
    calendar("2026-01-05", "2026-01-11").map(isWeekday),
    [true, true, true, true, true, false, false],
  );
});

test("calendar produces inclusive ranges, single days, leap crossings, and empty inverted ranges", () => {
  assert.deepEqual(calendar("2024-02-28", "2024-03-01"), ["2024-02-28", "2024-02-29", "2024-03-01"]);
  assert.deepEqual(calendar("2026-06-15", "2026-06-15"), ["2026-06-15"]);
  assert.deepEqual(calendar("2026-06-16", "2026-06-15"), []);
  assert.throws(() => calendar("bad", "2026-06-15"), /Invalid ISO date/);
  assert.throws(() => calendar("2026-06-15", "bad"), /Invalid ISO date/);
});
