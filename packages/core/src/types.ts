export type Bar = {
  /** ISO calendar date, YYYY-MM-DD (UTC). */
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

/** Daily bars per symbol, ascending by date. */
export type Series = Record<string, Bar[]>;

export type Metric = "net_return" | "max_drawdown" | "sharpe";
export type Operator = "gt" | "gte" | "lt" | "lte";
export type PerturbationScope = "any" | "all";

export type FalsificationRule = {
  metric: Metric;
  operator: Operator;
  threshold: number;
  perturbationScope: PerturbationScope;
};

export type CostModel = {
  /** Proportional fee per unit of traded notional. */
  fee: number;
  /** Slippage in currency per share. */
  slippage: number;
  /** Minimum fee per trade in currency (0 disables; requires capital). */
  minFee?: number;
  /** Notional capital used only when minFee > 0. */
  capital?: number;
};

export type RunConfig = CostModel & {
  strategy: string;
  params?: Record<string, number>;
  start: string;
  end: string;
  universe: string[];
  /** Extra signal delay in bars (0 = information through the prior close). */
  lag?: number;
};

export type LedgerEntry = {
  date: string;
  grossReturn: number;
  netReturn: number;
  turnover: number;
  executionCost: number;
  activePositions: number;
};

export type RawMetrics = {
  totalReturn: number;
  sharpe: number;
  maxDrawdown: number;
  annualizedVol: number;
  meanReturn: number;
  stdReturn: number;
  skew: number;
  kurtosis: number;
};

export type RunResult = {
  id: string;
  label: string;
  changed: string;
  category: string;
  returnPct: number;
  sharpe: number;
  drawdown: number;
  annualizedVol: number;
  observations: number;
  turnover: number;
  costPct: number;
  trades: number;
  path: number[];
  status: "succeeded" | "failed";
  error?: string;
  /** Present for seeded (tail) perturbations: the reported run is a quantile of this distribution. */
  distribution?: { seeds: number; quantile: number; min: number; median: number; max: number; metric: Metric };
};

export type DataMode = "controlled-synthetic" | "user-csv" | "open-pack" | "provider";

export type DataProvenance = {
  mode: DataMode;
  source: string;
  adjusted: boolean | null;
  symbols: string[];
  fingerprint: string;
  timing: string;
  notes?: string[];
};
