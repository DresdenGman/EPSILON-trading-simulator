import type { StrategySpec } from "./dsl.ts";

// The standard library rewrites every strategy that has existed in this
// repository as DSL data.
//
// Group A (exact): the three strategies of the public instrument
// (archive history: apps/lab/lib/backtest.ts, formerly instrument/lib/backtest.ts, engine revision
// epsilon-instrument-2026.08.30). Their DSL form reproduces the original
// signal function bar for bar; tests/golden-case-001.test.ts proves it.
//
// Group B (translated): the six Python implementations from
// archive/strategies/example_strategy.py and
// archive/backend/services/backtest_service.py. Those ran in a cash-and-shares
// engine; here they run in the weight engine. Signals are preserved exactly;
// cash-fraction sizing becomes a constant target weight. Each `notes` field
// states the translation so that no result is presented as the legacy number.

export const STDLIB: readonly StrategySpec[] = [
  {
    id: "buy-and-hold",
    name: "Buy & Hold",
    signal: "1",
    source: "apps/lab/lib/backtest.ts, formerly instrument/ (exact)",
    notes: "Fully invested in every asset of the universe, equal weight.",
  },
  {
    id: "moving-average-20",
    name: "Moving Average (20-day)",
    signal: "close[-1] > sma(close, lookback)",
    params: { lookback: { default: 20, axis: [10, 15, 20, 30, 40], min: 2, max: 250, integer: true, description: "Moving-average window in bars" } },
    source: "apps/lab/lib/backtest.ts, formerly instrument/ (exact)",
    notes: "Long when the prior close is above the mean of the previous `lookback` closes.",
  },
  {
    id: "momentum-2pct",
    name: "Momentum (2%)",
    signal: "close[-1] / close[-lookback] - 1 > threshold",
    params: {
      lookback: { default: 20, axis: [4, 10, 15, 20, 30, 40], min: 2, max: 250, integer: true, description: "close[-lookback] is the reference close; the default spans 19 intervals" },
      threshold: { default: 0.02, axis: [0, 0.01, 0.02, 0.03, 0.05], min: -1, max: 1, description: "Minimum momentum to be long" },
    },
    source: "apps/lab/lib/backtest.ts, formerly instrument/ (exact; case 001)",
    notes: "With lookback 20 the return runs from closes[i-20] to closes[i-1]: 19 close-to-close intervals, exactly as recorded case 001.",
  },
  {
    id: "legacy-example-buy-and-hold",
    name: "Legacy example · Buy & Hold (equal weight)",
    signal: "1",
    source: "archive/strategies/example_strategy.py BuyAndHoldStrategy (translated)",
    notes: "Original: buy equal cash amounts of every stock on the first day, integer shares, then hold. Weight engine: fully invested equal weight from the first bar.",
  },
  {
    id: "legacy-example-moving-average",
    name: "Legacy example · Moving Average",
    entry: "close[-1] > sma(close, lookback)",
    exit: "close[-1] < sma(close, lookback)",
    weight: 0.1,
    params: { lookback: { default: 20, axis: [10, 20, 30], min: 2, max: 250, integer: true } },
    source: "archive/strategies/example_strategy.py MovingAverageStrategy (translated)",
    notes: "Original sized each buy at 10% of remaining cash; translated as a 0.1 target weight per asset. Entry/exit hysteresis is preserved.",
  },
  {
    id: "legacy-example-momentum",
    name: "Legacy example · Momentum (10-day)",
    entry: "close[-1] / close[-1 - lookback] - 1 > threshold",
    exit: "close[-1] / close[-1 - lookback] - 1 < -threshold",
    weight: 0.15,
    params: {
      lookback: { default: 10, axis: [5, 10, 20], min: 1, max: 250, integer: true },
      threshold: { default: 0.02, axis: [0.01, 0.02, 0.05], min: 0, max: 1 },
    },
    source: "archive/strategies/example_strategy.py MomentumStrategy (translated)",
    notes: "Original sized each buy at 15% of remaining cash; translated as a 0.15 target weight per asset.",
  },
  {
    id: "legacy-service-buy-and-hold",
    name: "Legacy service · Buy & Hold (first asset)",
    signal: "1",
    weight: 0.95,
    assets: "first",
    source: "archive/backend/services/backtest_service.py buy_and_hold (translated)",
    notes: "Original bought the first stock with 95% of cash; translated as a 0.95 weight on the first asset of the universe.",
  },
  {
    id: "legacy-service-ma-crossover",
    name: "Legacy service · MA 5/20 crossover",
    entry: "sma(close, fast) > sma(close, slow)",
    exit: "sma(close, fast) < sma(close, slow)",
    weight: 0.1,
    params: {
      fast: { default: 5, axis: [3, 5, 10], min: 1, max: 100, integer: true },
      slow: { default: 20, axis: [15, 20, 40], min: 2, max: 250, integer: true },
    },
    source: "archive/backend/services/backtest_service.py moving_average (translated)",
    notes: "Original sized each buy at 10% of cash (min 1 share); translated as a 0.1 target weight per asset.",
  },
  {
    id: "legacy-service-momentum",
    name: "Legacy service · Momentum (EXP-001)",
    entry: "close[-1] / close[-lookback] - 1 > threshold",
    exit: "close[-1] / close[-lookback] - 1 < -threshold",
    weight: 0.15,
    params: {
      lookback: { default: 5, axis: [3, 5, 10, 20], min: 2, max: 250, integer: true, description: "closes[-1] vs closes[-5] in the original: 4 intervals" },
      threshold: { default: 0.02, axis: [0.01, 0.02, 0.05], min: 0, max: 1 },
    },
    source: "archive/backend/services/backtest_service.py momentum (translated; the EXP-001 strategy)",
    notes: "Original sized each buy at 15% of cash (min 1 share) with fills at the next close; translated as a 0.15 target weight per asset.",
  },
];

export function findStrategy(id: string): StrategySpec | undefined {
  return STDLIB.find((strategy) => strategy.id === id);
}

/** Map the instrument's v2 strategy labels to their exact stdlib ids. */
export const V2_STRATEGY_IDS: Record<string, string> = {
  "Buy & Hold": "buy-and-hold",
  "Moving Average (20-day)": "moving-average-20",
  "Momentum (2%)": "momentum-2pct",
};
