import { compileStrategy, decide, type BarArrays, type CompiledStrategy, type StrategySpec } from "./dsl.ts";
import { findStrategy } from "./stdlib.ts";
import { isIsoDate, toTime } from "./dates.ts";
import { membersAsOf, type MembershipEvent } from "./membership.ts";
import type { Bar, LedgerEntry, RawMetrics, RunConfig, RunResult, Series } from "./types.ts";

// The EPSILON weight engine.
//
// Every asset receives an equal allocation (1 / universe size). A strategy
// sets a target exposure in [0, 1] per asset per bar from information through
// the prior close (plus `lag` bars). The exposure earns that bar's
// close-to-close return. Costs are charged on exposure changes:
//   fee:       max(fee × traded notional, minFee) when minFee > 0, else fee × turnover
//   slippage:  turnover × slippage / prior close   (currency per share)
// With membership events, the allocation is 1 / members on that bar and only
// current members are held (spec/ENGINE.md, "Point-in-time membership").
// With minFee = 0 and no membership events this is exactly the original instrument engine
// (apps/lab/lib/backtest.ts, formerly instrument/lib/backtest.ts; revision epsilon-instrument-2026.08.30).

export const MIN_OBSERVATIONS = 20;

export class EngineError extends Error {}

export type EngineOutput = {
  metrics: RawMetrics;
  ledger: LedgerEntry[];
  path: number[];
  observations: number;
  turnover: number;
  cost: number;
  trades: number;
};

export type EngineOptions = {
  /** Entry and exit events. When given, each bar holds only the members known at its information cutoff. */
  membership?: readonly MembershipEvent[];
};

/** One return date and the symbols that share the equity on it. */
type Session = { date: string; members: ReadonlySet<string> };

function arraysFor(bars: Bar[]): BarArrays {
  return {
    open: bars.map((bar) => bar.open),
    high: bars.map((bar) => bar.high),
    low: bars.map((bar) => bar.low),
    close: bars.map((bar) => bar.close),
    volume: bars.map((bar) => bar.volume),
  };
}

export function resolveStrategy(strategy: string | StrategySpec): StrategySpec {
  if (typeof strategy !== "string") return strategy;
  const found = findStrategy(strategy);
  if (!found) throw new EngineError(`Unknown strategy "${strategy}".`);
  return found;
}

function sharedDates(universe: string[], series: Series, start: string, end: string): string[] {
  const from = toTime(start);
  const to = toTime(end);
  const counts = new Map<string, number>();
  for (const symbol of universe) for (const bar of series[symbol] ?? []) counts.set(bar.date, (counts.get(bar.date) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([date, count]) => count === universe.length && toTime(date) >= from && toTime(date) <= to)
    .map(([date]) => date)
    .sort();
}

function staticSessions(config: RunConfig, series: Series): Session[] {
  const members = new Set(config.universe);
  return sharedDates(config.universe, series, config.start, config.end).map((date) => ({ date, members }));
}

function checkMembership(universe: string[], events: readonly MembershipEvent[]): void {
  for (const { date, symbol, action } of events) {
    if (!isIsoDate(date)) throw new EngineError(`Invalid membership event date "${date}" for ${symbol}.`);
    if (action !== "in" && action !== "out") throw new EngineError(`Invalid membership action "${action}" for ${symbol} on ${date}.`);
  }
  for (const symbol of universe) if (!events.some((event) => event.symbol === symbol)) throw new EngineError(`No membership events for ${symbol}.`);
  // Resolving the last date walks the whole list, so an inconsistent event after the window fails too.
  const last = events.reduce((latest, event) => (event.date > latest ? event.date : latest), events[0].date);
  try { membersAsOf(events, last); } catch (error) { throw new EngineError((error as Error).message); }
}

/**
 * Sessions of a run with membership events. The calendar is every date on which
 * any universe symbol has a bar, so a member's missing bar is an error here
 * unless no symbol has a bar on that date.
 */
function memberSessions(config: RunConfig, series: Series, events: readonly MembershipEvent[], lag: number): Session[] {
  const { universe } = config;
  checkMembership(universe, events);
  const barDates = new Map(universe.map((symbol) => [symbol, new Set(series[symbol].map((bar) => bar.date))]));
  const calendar = [...new Set(universe.flatMap((symbol) => series[symbol].map((bar) => bar.date)))].sort();
  const from = toTime(config.start);
  const to = toTime(config.end);
  const sessions: Session[] = [];
  for (let index = 1; index < calendar.length; index += 1) {
    const date = calendar[index];
    if (toTime(date) < from || toTime(date) > to) continue;
    const prior = calendar[index - 1];
    const cutoff = calendar[index - 1 - lag];
    if (cutoff === undefined) throw new EngineError(`Membership for ${date} is unknown: no bars ${lag + 1} sessions earlier.`);
    const members = membersAsOf(events, cutoff);
    if (!members.length) throw new EngineError(`No members for ${date} (membership as of ${cutoff}).`);
    for (const symbol of members) {
      const dates = barDates.get(symbol);
      if (!dates) throw new EngineError(`${symbol} is a member as of ${cutoff} but is not in the universe.`);
      for (const needed of [prior, date]) if (!dates.has(needed)) throw new EngineError(`No bar for member ${symbol} on ${needed}.`);
    }
    sessions.push({ date, members: new Set(members) });
  }
  return sessions;
}

export function computeMetrics(returns: number[], path: number[]): RawMetrics {
  const n = returns.length;
  const totalReturn = path[path.length - 1] / path[0] - 1;
  const mean = returns.reduce((sum, value) => sum + value, 0) / n;
  const variance = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(n - 1, 1);
  const std = Math.sqrt(variance);
  const annualizedVol = Math.sqrt(252 * variance);
  const sharpe = annualizedVol > 0 ? (Math.sqrt(252) * mean) / std : 0;
  let peak = path[0];
  let maxDrawdown = 0;
  for (const value of path) { peak = Math.max(peak, value); maxDrawdown = Math.min(maxDrawdown, value / peak - 1); }
  const m2 = returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / n;
  const m3 = returns.reduce((sum, value) => sum + (value - mean) ** 3, 0) / n;
  const m4 = returns.reduce((sum, value) => sum + (value - mean) ** 4, 0) / n;
  return {
    totalReturn,
    sharpe,
    maxDrawdown,
    annualizedVol,
    meanReturn: mean,
    stdReturn: std,
    skew: m2 > 0 ? m3 / m2 ** 1.5 : 0,
    kurtosis: m2 > 0 ? m4 / m2 ** 2 : 3,
  };
}

export function compile(config: RunConfig, strategy?: StrategySpec): CompiledStrategy {
  return compileStrategy(strategy ?? resolveStrategy(config.strategy), config.params ?? {});
}

export function runEngine(config: RunConfig, series: Series, strategySpec?: StrategySpec, options: EngineOptions = {}): EngineOutput {
  const strategy = compile(config, strategySpec);
  const universe = config.universe;
  if (!universe.length) throw new EngineError("The universe is empty.");
  if (new Set(universe).size !== universe.length) throw new EngineError("universe must not contain duplicate symbols.");
  for (const symbol of universe) if (!series[symbol]?.length) throw new EngineError(`No bars for ${symbol}.`);
  const lag = config.lag ?? 0;
  if (!Number.isInteger(lag) || lag < 0 || lag > 20) throw new EngineError("lag must be an integer from 0 to 20.");
  if (!Number.isFinite(config.fee) || config.fee < 0) throw new EngineError("fee must be a finite, non-negative number.");
  if (!Number.isFinite(config.slippage) || config.slippage < 0) throw new EngineError("slippage must be a finite, non-negative number.");
  const minFee = config.minFee ?? 0;
  if (!Number.isFinite(minFee) || minFee < 0) throw new EngineError("minFee must be a finite, non-negative number.");
  const capital = config.capital ?? 100_000;
  if (!Number.isFinite(capital) || capital < 0) throw new EngineError("capital must be a finite, non-negative number.");
  if (minFee > 0 && capital === 0) throw new EngineError("capital must be positive when minFee is set.");

  const traded = strategy.assets === "first" ? new Set([universe[0]]) : new Set(universe);
  const { membership } = options;
  const sessions = membership ? memberSessions(config, series, membership, lag) : staticSessions(config, series);
  const indexes = Object.fromEntries(universe.map((symbol) => [symbol, new Map(series[symbol].map((bar, index) => [bar.date, index]))]));
  const arrays = Object.fromEntries(universe.map((symbol) => [symbol, arraysFor(series[symbol])]));
  const previous: Record<string, number> = {};
  const longState: Record<string, boolean> = {};
  const lastClose: Record<string, number> = {};
  const ledger: LedgerEntry[] = [];
  const path = [100];
  let trades = 0;
  let previousDivisor = sessions[0]?.members.size ?? 0;

  for (const { date, members } of sessions) {
    const divisor = members.size;
    // A change in N resizes every allocation, so the held exposure is restated in units of the new 1/N.
    const resize = divisor / previousDivisor;
    let gross = 0;
    let net = 0;
    let turnover = 0;
    let executionCost = 0;
    let activePositions = 0;
    let complete = true;
    const equity = path[path.length - 1] / 100 * capital;
    for (const symbol of universe) {
      const closes = arrays[symbol].close;
      let exposure = 0;
      let marketReturn = 0;
      let priorClose: number;
      if (members.has(symbol)) {
        const index = indexes[symbol].get(date);
        if (index === undefined || index < 1) { complete = false; break; }
        if (traded.has(symbol)) {
          const decision = decide(strategy, arrays[symbol], index, lag, longState[symbol] ?? false);
          exposure = decision.exposure;
          longState[symbol] = decision.long;
        }
        priorClose = closes[index - 1];
        marketReturn = closes[index] / priorClose - 1;
        lastClose[symbol] = closes[index];
      } else {
        if (!previous[symbol]) continue;
        // The symbol left: its position is closed at the prior close, so it needs no bar on this date.
        priorClose = lastClose[symbol];
        longState[symbol] = false;
      }
      const symbolTurnover = Math.abs(exposure - (previous[symbol] ?? 0) * resize);
      let symbolCost: number;
      if (minFee > 0 && symbolTurnover > 0) {
        const allocation = equity / divisor;
        const notional = symbolTurnover * allocation;
        const feeCash = Math.max(config.fee * notional, minFee);
        symbolCost = feeCash / allocation + symbolTurnover * (config.slippage / Math.max(priorClose, 0.01));
      } else {
        symbolCost = symbolTurnover * (config.fee + config.slippage / Math.max(priorClose, 0.01));
      }
      if (symbolTurnover > 0) trades += 1;
      const symbolGross = exposure * marketReturn;
      gross += symbolGross;
      net += symbolGross - symbolCost;
      turnover += symbolTurnover;
      executionCost += symbolCost;
      activePositions += exposure > 0 ? 1 : 0;
      previous[symbol] = exposure;
    }
    if (!complete) continue;
    previousDivisor = divisor;
    const netReturn = net / divisor;
    ledger.push({ date, grossReturn: gross / divisor, netReturn, turnover: turnover / divisor, executionCost: executionCost / divisor, activePositions });
    path.push(path[path.length - 1] * (1 + netReturn));
  }

  if (ledger.length < MIN_OBSERVATIONS) throw new EngineError(`At least ${MIN_OBSERVATIONS} aligned market observations are required; found ${ledger.length}.`);
  const metrics = computeMetrics(ledger.map((entry) => entry.netReturn), path);
  return {
    metrics,
    ledger,
    path,
    observations: ledger.length,
    turnover: ledger.reduce((sum, entry) => sum + entry.turnover, 0),
    cost: ledger.reduce((sum, entry) => sum + entry.executionCost, 0),
    trades,
  };
}

export function samplePath(path: number[], points = 32): number[] {
  return Array.from({ length: points }, (_, index) => path[Math.min(path.length - 1, Math.round((index * (path.length - 1)) / (points - 1)))]);
}

/** Rounded, export-ready run record (same rounding as evidence v2). */
export function toRunResult(output: EngineOutput, meta: { id: string; label: string; changed: string; category: string }): RunResult {
  return {
    ...meta,
    returnPct: Number((output.metrics.totalReturn * 100).toFixed(2)),
    sharpe: Number(output.metrics.sharpe.toFixed(3)),
    drawdown: Number((output.metrics.maxDrawdown * 100).toFixed(2)),
    annualizedVol: Number((output.metrics.annualizedVol * 100).toFixed(2)),
    observations: output.observations,
    turnover: Number(output.turnover.toFixed(3)),
    costPct: Number((output.cost * 100).toFixed(3)),
    trades: output.trades,
    path: samplePath(output.path).map((value) => Number(value.toFixed(4))),
    status: "succeeded",
  };
}

export function failedRun(meta: { id: string; label: string; changed: string; category: string }, error: unknown): RunResult {
  return {
    ...meta,
    returnPct: 0, sharpe: 0, drawdown: 0, annualizedVol: 0, observations: 0, turnover: 0, costPct: 0, trades: 0, path: [],
    status: "failed",
    error: error instanceof Error ? error.message.slice(0, 200) : "Computation failed",
  };
}
