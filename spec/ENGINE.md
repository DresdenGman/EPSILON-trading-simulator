# Engine

## Inputs

A run configuration has `strategy` (an id or a DSL specification), optional
`params`, `start`/`end` (ISO dates, inclusive), `universe` (1–8 symbols),
`fee` (proportional, per unit of traded notional), `slippage` (currency per
share), optional `minFee` (currency per trade; requires `capital`, default
100 000) and optional `lag` (integer 0–20 bars of extra signal delay).

## Dates

The engine MUST use the dates on which **every** universe symbol has a bar,
within `[start, end]`, in ascending order. A date whose bar is the first bar of
any symbol's series is skipped (there is no prior close).

## Timing

For date index `i` of a symbol's series, the strategy is evaluated with anchor
`i − lag`: `close[-1]` is the close at `anchor − 1`, so with `lag = 0` the
decision uses information through the prior close. The decided exposure earns
the close-to-close return `close[i] / close[i−1] − 1`.

## Allocation and costs

Each symbol holds `1/N` of equity. The exposure `e ∈ [0, 1]` of a symbol is the
strategy's output times its `weight`; symbols outside the traded set (`assets:
"first"`) have exposure 0. Turnover is `|e − e_prev|`.

Without a minimum fee: `cost = turnover × (fee + slippage / max(close[i−1], 0.01))`.

With `minFee > 0` and turnover > 0: `allocation = equity/N` where `equity =
path/100 × capital` at the start of the day; `cost = max(fee × turnover ×
allocation, minFee) / allocation + turnover × slippage / max(close[i−1], 0.01)`.

A trade is counted for every symbol-day with turnover > 0.

Daily portfolio net return is the mean over symbols of `e × r − cost`. The
equity path starts at 100 and compounds.

## Metrics

With `n` daily net returns, mean `μ`, sample variance `s²` (divisor `n − 1`):
total return `path_end/100 − 1`; annualized volatility `√(252 s²)`; Sharpe
`√252 μ / s` (0 if volatility is 0); maximum drawdown is the minimum of
`path/peak − 1`, which is always zero or negative (`<= 0`); skew and
(non-excess) kurtosis use population moments.
Summation MUST be left to right without compensation. A run with fewer than 20
observations MUST fail.

## Reported values

Run records round half away from zero on the exact binary value (ECMAScript
`toFixed`): return, drawdown and volatility in percent to 2 places, Sharpe to 3,
turnover and cost percent to 3, the 32-point sampled path to 4.

Maximum drawdown is reported as zero or negative percent (`<= 0%`). A rule
requiring drawdown to stay smaller than 15% is written
`{ "metric": "max_drawdown", "operator": "gt", "threshold": -15, "perturbationScope": "all" }`
(or `"operator": "gte"` for at most 15%).
