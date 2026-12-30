# Breaking distance ε\*

ε\* is the smallest distance from the baseline, along one assumption axis, at
which the falsification rule stops holding.

| Axis | Unit | Scan |
|---|---|---|
| fee, slippage | multiple of baseline | grid 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64; then 14 geometric bisection steps |
| lag | extra bars | 0–10 |
| window | calendar days, forward and backward | 5, 10, 15, 20, 30, 45, 60, 90, 120; then integer bisection |
| drop-asset | assets removed | each single symbol |

Both engines reject any other axis name with an error that lists the valid ones.

Statuses: `breaks` (ε\* and a bracket), `unbreakable` (holds over the scanned
range), `baseline-fails` (ε\* = 0), `not-applicable` (e.g. a zero baseline fee
cannot be multiplied), `error` (the baseline itself could not run).

For `fee` and `slippage`, the bracket ends `[low, high]` are rounded to 6
significant figures and ε\* is `high` rounded to 4 significant figures (half away
from zero). For `window`, forward (`+d`) and backward (`-d`) shifts are scanned
separately, truncating each direction before the first out-of-data (`null`)
step; the unshifted baseline `0` is recorded in `scanned` for presentation, not
counted in `transitions`.

`transitions` counts consecutive pass/fail changes across non-null grid samples
in one scan, and `nonMonotonic` is `transitions > 1` (on `window`, `transitions`
is `max(forwardTransitions, backwardTransitions)`). When the baseline fails,
`nonMonotonic` is `false`. On a `breaks` result, `window` picks the nearest
failing direction (breaking ties in favor of `forward`) and sets `ε*` to that
integer day count; `not-applicable`, `error`, and `baseline-fails` keep
`nonMonotonic` `false` and `ε*` `null` (or `0` when the baseline fails). A
window scan stops at the data boundary and says so. Likewise, a lag scan stops
before the first lag step that cannot run (for example when total lag exceeds
the engine's 20-bar cap), reports the last extra lag actually reached
(`holds up to +k bars`), and notes the early stop.

`fragility` ∈ [0, 1] ranks axes for presentation only (`1` when
`baseline-fails`, `0` when `unbreakable`, `not-applicable`, or `error`), rounded
to 3 decimal places:
- `fee`, `slippage`: `max(0, 1 - ln(ε*) / ln(64))`
- `lag`: `max(0, 1 - ε* / 10)`
- `window`: `max(0, 1 - ε* / 120)`
- `drop-asset`: `0.5 + 0.5 * (breakers / universeLength)`

The weakest axis is the `breaks` or `baseline-fails` axis with the highest
`fragility` (or `null` when none breaks or fails).

## Survival surface

The surface evaluates two distinct axes on a grid of at most 400 cells.
Each axis is `fee`, `slippage`, `lag` or `window`; any other name is rejected.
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
