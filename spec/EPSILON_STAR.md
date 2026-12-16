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

The survival surface evaluates the rule on a grid over two axes (default fee
1–34× by lag 0–5; at most 400 cells) and reports the survival rate.
