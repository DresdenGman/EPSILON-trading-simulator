import assert from "node:assert/strict";
import { test } from "node:test";
import { membersAsOf, parseMembershipCsv, type MembershipEvent } from "../src/membership.ts";

test("entry, exit, and re-entry follow inclusive boundary dates", () => {
  const events = parseMembershipCsv([
    "date,symbol,action",
    "2024-03-01,AAPL,in",
    "2024-06-01,AAPL,out",
    "2024-09-01,AAPL,in",
  ].join("\n"));

  assert.deepEqual(membersAsOf(events, "2024-02-29"), []);
  assert.deepEqual(membersAsOf(events, "2024-03-01"), ["AAPL"]);
  assert.deepEqual(membersAsOf(events, "2024-05-31"), ["AAPL"]);
  assert.deepEqual(membersAsOf(events, "2024-06-01"), []);
  assert.deepEqual(membersAsOf(events, "2024-08-31"), []);
  assert.deepEqual(membersAsOf(events, "2024-09-01"), ["AAPL"]);
});

test("no look-ahead: future events do not affect earlier dates", () => {
  const earlier = parseMembershipCsv([
    "date,symbol,action",
    "2024-03-01,MSFT,in",
    "2024-03-01,AAPL,in",
  ].join("\n"));
  const withFuture = parseMembershipCsv([
    "date,symbol,action",
    "2024-03-01,MSFT,in",
    "2024-03-01,AAPL,in",
    "2024-05-01,AAPL,out",
    "2024-05-01,SPY,in",
  ].join("\n"));

  assert.deepEqual(membersAsOf(withFuture, "2024-04-01"), membersAsOf(earlier, "2024-04-01"));
  assert.deepEqual(membersAsOf(withFuture, "2024-04-01"), ["AAPL", "MSFT"]);
});

test("resolved members are sorted and deduplicated, and empty sets are supported", () => {
  assert.deepEqual(parseMembershipCsv("date,symbol,action\n"), []);
  assert.deepEqual(membersAsOf([], "2024-03-01"), []);

  const events = parseMembershipCsv("\uFEFFdate,symbol,action\r\n2024-04-01,BRK.B,in\r\n2024-03-01,MSFT,in\r\n2024-03-01,AAPL,in\r\n2024-03-15,AAPL,in\r\n2024-05-01,AAPL,out\r\n2024-05-01,BRK.B,out\r\n2024-05-01,MSFT,out\r\n");
  assert.deepEqual(membersAsOf(events, "2024-02-29"), []);
  assert.deepEqual(membersAsOf(events, "2024-04-01"), ["AAPL", "BRK.B", "MSFT"]);
  assert.deepEqual(membersAsOf(events, "2024-05-01"), []);
});

test("unsorted CSV rows parse in chronological order", () => {
  const events = parseMembershipCsv([
    "date,symbol,action",
    "2024-06-01,AAPL,out",
    "2024-03-01,AAPL,in",
  ].join("\n"));

  assert.deepEqual(events, [
    { date: "2024-03-01", symbol: "AAPL", action: "in" },
    { date: "2024-06-01", symbol: "AAPL", action: "out" },
  ]);
  assert.deepEqual(membersAsOf(events, "2024-04-01"), ["AAPL"]);
  assert.deepEqual(membersAsOf(events, "2024-06-01"), []);
});

test("malformed CSV inputs throw errors naming the line", () => {
  assert.throws(() => parseMembershipCsv(""), /header row/);
  assert.throws(() => parseMembershipCsv("date,ticker,action\n2024-03-01,AAPL,in"), /line 1/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-02-30,AAPL,in"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n\n2024/03/01,AAPL,in"), /line 3/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,aapl,in"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,BAD_SYM,in"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL,add"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL,in\n2024-03-01,AAPL,out"), /line 3/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL,in\n2024-03-01,AAPL,in"), /line 3/);
});

test("out for a symbol that is not a member throws in both parser and resolver", () => {
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL,out"), /line 2/);
  assert.throws(() => parseMembershipCsv("date,symbol,action\n2024-03-01,AAPL,in\n2024-04-01,AAPL,out\n2024-05-01,AAPL,out"), /line 4/);

  const raw: MembershipEvent[] = [{ date: "2024-03-01", symbol: "AAPL", action: "out" }];
  assert.throws(() => membersAsOf(raw, "2024-03-01"), /AAPL/);
  assert.throws(() => membersAsOf([], "2024-02-30"), /date/);
});
