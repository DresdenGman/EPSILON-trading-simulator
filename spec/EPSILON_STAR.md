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
cannot be multiplied, or a one-asset universe has nothing to remove), `error`
(the baseline itself could not run).

For `fee` and `slippage`, geometric bisection runs 14 steps between the last
passing grid point (`low`) and the first failing grid point (`high`); `epsilonStar`
is `high` rounded to 4 significant figures (`Number(high.toPrecision(4))`), and
`bracket` is `[low, high]` each rounded to 6 significant figures. For `window`,
integer bisection narrows `[low, high]` until `high - low <= 1`, stopping early
if a midpoint lacks data; `epsilonStar` is the nearest `high` across forward and
backward directions, and `detail` is `"forward"` or `"backward"` (with forward
preferred on a tie).

`transitions` counts pass/fail sign changes across non-error points on the
coarse grid. For `window`, forward and backward grids are counted separately
without including the unshifted baseline, and `transitions` is the maximum of
the two counts. `nonMonotonic` is `transitions > 1`, except when the baseline
fails (where `nonMonotonic` is `false`). When `nonMonotonic` is set, ε\* is the
nearest break, **not** a cliff beyond which the claim always fails. A window
scan stops at the data boundary and says so.

`fragility` ∈ [0, 1] ranks axes for presentation only (rounded to 3 decimal
places; `1` for `baseline-fails`, `0` for `unbreakable`, `not-applicable`, and
`error`). When an axis `breaks`:
- `fee`, `slippage`: `max(0, 1 - ln(epsilonStar) / ln(64))`
- `lag`: `max(0, 1 - epsilonStar / 10)`
- `window`: `max(0, 1 - epsilonStar / 120)`
- `drop-asset`: `0.5 + 0.5 * (breakingSymbols / universeLength)`

The weakest axis is the `breaks` or `baseline-fails` axis with the highest
fragility (preserving axis order on ties).

The survival surface evaluates the rule on a grid over two axes (default fee
1–34× by lag 0–5; at most 400 cells) and reports the survival rate.
