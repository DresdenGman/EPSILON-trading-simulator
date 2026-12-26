# Breaking distance ε\*

ε\* is the smallest distance from the baseline, along one assumption axis, at
which the falsification rule stops holding.

| Axis | Unit | Scan |
|---|---|---|
| fee, slippage | multiple of baseline | grid 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64; then 14 geometric bisection steps |
| lag | extra bars | 0–10 |
| window | calendar days, forward and backward | 5, 10, 15, 20, 30, 45, 60, 90, 120; then integer bisection |
| drop-asset | assets removed | each single symbol |

Statuses: `breaks` (ε\* and a bracket), `unbreakable` (holds over the scanned
range), `baseline-fails` (ε\* = 0), `not-applicable` (e.g. a zero baseline fee
cannot be multiplied), `error` (the baseline itself could not run).

`nonMonotonic` is set when pass/fail changes more than once along the scanned
grid: then ε\* is the nearest break, **not** a cliff beyond which the claim
always fails. A window scan stops at the data boundary and says so.

`fragility` ∈ [0, 1] ranks axes for presentation only (1 = already broken).
The weakest axis is the breaking or failing axis with the highest fragility.

## Survival surface

The surface evaluates two distinct axes on a grid of at most 400 cells.
The default grid uses fee multipliers 1, 2, 3, 5, 8, 13, 21, 34 on x and
extra lag of 0–5 bars on y. Fee and slippage values multiply the respective
baseline costs. Lag values add bars to the baseline lag (zero if omitted).
Window values add calendar days to both baseline dates.

Each `cells[yIndex][xIndex]` records `pass` from the unrounded metric and
`metric` rounded to 4 decimals. Return and maximum drawdown use percentage
points. Sharpe is unscaled. If a run cannot be computed, both fields are
`null` and the cell is excluded from `evaluated` and the survival rate.
`survivalRate` is the number of passing cells divided by `evaluated`, rounded
to 4 decimals, or 0 when no cells could be evaluated.
