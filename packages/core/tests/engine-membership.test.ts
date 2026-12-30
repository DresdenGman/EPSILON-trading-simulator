import assert from "node:assert/strict";
import { test } from "node:test";
import { EngineError, runEngine } from "../src/engine.ts";
import { syntheticData } from "../src/data.ts";
import { shiftDays } from "../src/dates.ts";
import type { StrategySpec } from "../src/dsl.ts";
import type { MembershipAction, MembershipEvent } from "../src/membership.ts";
import type { LedgerEntry, RunConfig, Series } from "../src/types.ts";
import { barsFrom } from "./helpers.ts";

// A, B and C earn a constant 1%, 2% and 3% a day, so every ledger entry can be checked by hand.
const START = "2024-01-01";
const DAYS = 60;
const series: Series = {
  A: barsFrom(START, Array(DAYS).fill(0.01)),
  B: barsFrom(START, Array(DAYS).fill(0.02)),
  C: barsFrom(START, Array(DAYS).fill(0.03)),
};
const dates = series.A.map((bar) => bar.date);
const config: RunConfig = { strategy: "buy-and-hold", start: dates[1], end: dates[DAYS], universe: ["A", "B"], fee: 0.001, slippage: 0 };
const events = (...rows: Array<[string, string, MembershipAction]>): MembershipEvent[] => rows.map(([date, symbol, action]) => ({ date, symbol, action }));
const both = events([START, "A", "in"], [START, "B", "in"]);
const run = (membership: MembershipEvent[], overrides: Partial<RunConfig> = {}, data = series, strategy?: StrategySpec) => runEngine({ ...config, ...overrides }, data, strategy, { membership });
const until = (symbol: string, last: string): Series => ({ ...series, [symbol]: series[symbol].filter((bar) => bar.date <= last) });
const without = (symbol: string, date: string): Series => ({ ...series, [symbol]: series[symbol].filter((bar) => bar.date !== date) });
const on = (ledger: LedgerEntry[], date: string) => ledger.find((entry) => entry.date === date) as LedgerEntry;
const near = (actual: number, expected: number, label?: string) => assert.ok(Math.abs(actual - expected) < 1e-12, `${label ?? "value"}: ${actual} vs ${expected}`);

test("a universe whose symbols are all members throughout gives the static run bit for bit", () => {
  const universe = ["SPY", "QQQ", "IWM"];
  const data = syntheticData(universe, "2024-01-01", "2024-12-31").series;
  const membership = universe.map((symbol): MembershipEvent => ({ date: "2024-01-01", symbol, action: "in" }));
  for (const strategy of ["buy-and-hold", "moving-average-20", "momentum-2pct", "legacy-service-ma-crossover", "legacy-example-moving-average"]) {
    for (const extra of [{}, { lag: 3 }, { minFee: 1, capital: 50_000 }]) {
      const base: RunConfig = { strategy, start: "2024-03-01", end: "2024-12-31", universe, fee: 0.001, slippage: 0.02, ...extra };
      assert.deepEqual(runEngine(base, data, undefined, { membership }), runEngine(base, data), `${strategy} ${JSON.stringify(extra)}`);
    }
  }
});

test("entry: an event is used from the first session after its date, and N grows with it", () => {
  const { ledger } = run(events([START, "A", "in"], [dates[10], "B", "in"]));
  near(on(ledger, dates[10]).grossReturn, 0.01, "still A alone on the event date");
  const entry = on(ledger, dates[11]);
  near(entry.grossReturn, (0.01 + 0.02) / 2);
  assert.equal(entry.activePositions, 2);
  near(entry.turnover, 1, "half of equity sold from A and half bought in B");
  near(entry.executionCost, 0.001);
  near(on(ledger, dates[12]).turnover, 0);
});

test("exit: a delisted symbol is closed at its last close, on the weight it was held at", () => {
  const { ledger, trades } = run([...both, ...events([dates[30], "B", "out"])], { slippage: 0.5 }, until("B", dates[30]));
  assert.equal(ledger.length, DAYS, "the calendar does not end with the delisted symbol");
  near(on(ledger, dates[30]).grossReturn, 0.015, "held on its exit date");
  const exit = on(ledger, dates[31]);
  near(exit.grossReturn, 0.01, "A alone");
  assert.equal(exit.activePositions, 1);
  near(exit.turnover, 1, "half of equity sold from B and moved to A");
  near(exit.executionCost, 0.5 * (0.001 + 0.5 / series.B[30].close) + 0.5 * (0.001 + 0.5 / series.A[30].close));
  assert.equal(trades, 4);
});

test("the minimum fee of an exit is charged once on the money traded", () => {
  const { ledger, path } = run([...both, ...events([dates[30], "B", "out"])], { fee: 0, minFee: 5, capital: 10_000 });
  near(on(ledger, dates[31]).executionCost, 10 / (path[30] / 100 * 10_000), "two trades at the minimum fee");
});

test("re-entry starts flat and buys again", () => {
  const { ledger, trades } = run([...both, ...events([dates[20], "B", "out"], [dates[40], "B", "in"])]);
  assert.deepEqual([dates[20], dates[21], dates[40], dates[41]].map((date) => on(ledger, date).activePositions), [2, 1, 1, 2]);
  near(on(ledger, dates[41]).turnover, 1);
  assert.equal(trades, 2 + 2 + 2);
});

test("re-entry does not restore the long state of an entry/exit strategy", () => {
  // Enters only on the bar after the close passes 110 and never exits by itself. A stays above it from the first event on.
  const once: StrategySpec = { id: "cross-110", name: "Cross 110", entry: "close > 110 and close[-2] <= 110", exit: "0" };
  const membership = [...both, ...events([dates[20], "A", "out"], [dates[40], "A", "in"])];
  const { ledger } = run(membership, {}, series, once);
  assert.deepEqual([dates[20], dates[21], dates[41], dates[60]].map((date) => on(ledger, date).activePositions), [2, 1, 1, 1]);
});

test("a former member may stop having bars and return with them", () => {
  const data = { ...series, B: series.B.filter((bar) => bar.date <= dates[20] || bar.date >= dates[40]) };
  const membership = [...both, ...events([dates[20], "B", "out"], [dates[40], "B", "in"])];
  assert.deepEqual(run(membership, {}, data), run(membership));
});

test("no look-ahead: a later event changes nothing up to and including its own date", () => {
  const known = run(both).ledger;
  const changed = run([...both, ...events([dates[35], "B", "out"])]).ledger;
  assert.deepEqual(changed.slice(0, 35), known.slice(0, 35));
  assert.equal(known[34].date, dates[35]);
  assert.notDeepEqual(changed[35], known[35]);
});

test("lag delays the use of an event by the same number of sessions", () => {
  const membership = [...both, ...events([dates[35], "B", "out"])];
  for (const lag of [0, 1, 5]) {
    const { ledger } = run(membership, { lag, start: dates[10] });
    assert.equal(on(ledger, dates[35 + lag]).activePositions, 2, `lag ${lag}`);
    assert.equal(on(ledger, dates[36 + lag]).activePositions, 1, `lag ${lag}`);
  }
});

test("an event on a non-trading day applies from the next cutoff", () => {
  const saturday = shiftDays(dates[4], 1);
  assert.equal(shiftDays(saturday, 2), dates[5]);
  const { ledger } = run([...both, ...events([saturday, "B", "out"])]);
  assert.equal(on(ledger, dates[5]).activePositions, 2, "Monday is decided at Friday's close");
  assert.equal(on(ledger, dates[6]).activePositions, 1);
});

test('assets "first" holds the first universe symbol only while it is a member', () => {
  const first: StrategySpec = { id: "first-only", name: "First only", signal: "1", assets: "first" };
  const { ledger } = run([...both, ...events([dates[30], "A", "out"])], {}, series, first);
  near(on(ledger, dates[30]).grossReturn, 0.005);
  near(on(ledger, dates[31]).turnover, 0.5);
  near(on(ledger, dates[32]).grossReturn, 0);
});

test("a member without a bar fails the run and names the symbol and date", () => {
  const cases: Array<[string, MembershipEvent[], Series, Partial<RunConfig>, RegExp]> = [
    ["gap", both, without("B", dates[25]), {}, new RegExp(`No bar for member B on ${dates[25]}`)],
    ["prices stop before the exit", [...both, ...events([dates[30], "B", "out"])], until("B", dates[29]), {}, new RegExp(`No bar for member B on ${dates[30]}`)],
    ["prices stop while lag still holds it", [...both, ...events([dates[30], "B", "out"])], until("B", dates[30]), { lag: 1, start: dates[5] }, new RegExp(`No bar for member B on ${dates[31]}`)],
    ["enters before its first bar", both, { ...series, B: series.B.slice(5) }, {}, new RegExp(`No bar for member B on ${dates[0]}`)],
  ];
  for (const [label, membership, data, overrides, message] of cases) {
    assert.throws(() => run(membership, overrides, data), (error: unknown) => error instanceof EngineError && message.test(error.message), label);
  }
  assert.equal(runEngine(config, without("B", dates[25])).observations, DAYS - 1, "a run without events still drops the date");
});

test("membership that cannot be established fails the run", () => {
  const cases: Array<[string, () => unknown, RegExp]> = [
    ["member outside the universe", () => run([...both, ...events([dates[10], "C", "in"])]), new RegExp(`C is a member as of ${dates[10]} but is not in the universe`)],
    ["universe symbol without events", () => run(both, { universe: ["A", "B", "C"] }), /No membership events for C/],
    ["empty event list", () => run([]), /No membership events for A/],
    ["starts before the first event", () => run(events([dates[5], "A", "in"], [dates[5], "B", "in"])), new RegExp(`No members for ${dates[1]} \\(membership as of ${dates[0]}\\)`)],
    ["everyone left", () => run([...both, ...events([dates[30], "A", "out"], [dates[30], "B", "out"])]), new RegExp(`No members for ${dates[31]}`)],
    ["no session for the lagged cutoff", () => run(both, { lag: 2 }), new RegExp(`Membership for ${dates[1]} is unknown`)],
    ["bad date", () => run([...both, ...events(["2024-2-1", "B", "out"])]), /Invalid membership event date "2024-2-1" for B/],
    ["bad action", () => run([...both, { date: dates[9], symbol: "B", action: "OUT" as MembershipAction }]), /Invalid membership action "OUT" for B/],
    ["out for a non-member", () => run([...both, ...events([dates[9], "B", "out"], [dates[12], "B", "out"])]), new RegExp(`Cannot remove B on ${dates[12]}`)],
    ["out for a non-member after the window", () => run([...both, ...events([dates[40], "B", "out"], [dates[45], "B", "out"])], { end: dates[40] }), new RegExp(`Cannot remove B on ${dates[45]}`)],
    ["two events on one date", () => run([...both, ...events([dates[9], "B", "out"], [dates[9], "B", "in"])]), new RegExp(`Duplicate membership event for B on ${dates[9]}`)],
  ];
  for (const [label, fails, message] of cases) {
    assert.throws(fails, (error: unknown) => error instanceof EngineError && message.test(error.message), label);
  }
});

test("a date on which no universe symbol has a bar is not a session", () => {
  const membership = [...both, ...events([dates[30], "A", "out"])];
  const stopped: Series = { A: until("A", dates[30]).A, B: until("B", dates[40]).B };
  assert.equal(run(membership, {}, stopped).ledger.at(-1)?.date, dates[40], "the data end at B's last bar");
  // A non-member's bars extend the calendar, so the same gap in B is now visible.
  assert.throws(() => run(membership, {}, { ...stopped, A: series.A }), new RegExp(`No bar for member B on ${dates[41]}`));
});
