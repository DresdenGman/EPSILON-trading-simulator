# Engine

## Inputs

A run configuration has `strategy` (an id or a DSL specification), optional
`params`, `start`/`end` (ISO dates, inclusive), `universe` (1–8 symbols),
`fee` (proportional, per unit of traded notional), `slippage` (currency per
share), optional `minFee` (currency per trade; requires `capital`, default
100 000) and optional `lag` (integer 0–20 bars of extra signal delay). A run
MAY also receive membership events (see
[Point-in-time membership](#point-in-time-membership)). They are an engine
input next to the bars, not a configuration field.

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

## Point-in-time membership

This section applies only to a run that receives membership events
(`date`, `symbol`, `in` or `out`, as in [DATA.md](DATA.md#membership-file)). A
run without them follows the sections above unchanged. `universe` then lists the
symbols the run may hold, and the events decide when it holds them.

**Calendar.** The sessions are the dates on which **any** universe symbol has a
bar, in ascending order. The run covers the sessions within `[start, end]`. The
first session of the data is skipped (there is no prior close). The engine has no
exchange calendar. It cannot see a trading day on which no universe symbol has
a bar, so bars that all stop before `end` shorten the run, as they do without
events. A bar of a symbol that is not a member at the time still makes its date
a session, so symbols with different trading calendars do not mix in one run.

**Members.** For session `k` the information cutoff is session `k − 1 − lag`,
the same delay the signal has. The members are the symbols whose latest event
dated on or before the cutoff is `in`. An event dated on the return day is
therefore never used for that day: with `lag = 0`, a symbol with an `out` on
session `d` is held through the close of `d` and closed for the next session.

**Allocation.** Each member holds `1/N` of equity, where `N` is the number of
members in that session. With `assets: "first"` only the first `universe` symbol
is traded, and only while it is a member. A symbol that leaves gets exposure 0,
and a symbol that enters or re-enters starts flat. Signals read the symbol's own
bars, including those from before it entered.

**Costs.** When `N` changes, every held allocation is resized, so turnover
compares exposures in units of the new allocation: `|e − e_prev × N / N_prev|`.
With a constant `N` this is `|e − e_prev|`. A symbol that leaves is charged on
the weight it was held at, with slippage relative to its last held close (the
prior close of the session in which it is closed). It needs no bar in that
session. The other cost rules apply with this `N`. Daily net return is the sum
of `e × r − cost` over members and leaving symbols, divided by `N`.

**Failures.** The run MUST fail, and MUST NOT skip the session or assume a price
or a delisting return, when

- a member has no bar on a session or on the session before it (the error names
  the symbol and the date). This includes a symbol whose bars stop before its
  exit takes effect, and with `lag > 0` a member needs bars for `lag` more
  sessions after its `out` date;
- a member is not in `universe`, or a `universe` symbol has no events;
- a session has no members, or no session exists at its cutoff;
- any event, even one after `end`, is invalid: a bad date or action, two events
  for one symbol on one date, or an `out` for a symbol that is not a member.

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
