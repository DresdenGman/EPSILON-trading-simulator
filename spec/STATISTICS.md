# Statistics

**Trial ledger.** Every distinct configuration kept in the ledger (in the lab,
persisted in the browser across tabs) is a trial (identified by the canonical
hash of the configuration); repeating an identical configuration adds nothing.

**Deflated Sharpe ratio** (Bailey & López de Prado, 2014). With per-period
Sharpe `SR`, `T` observations, skew `γ3`, kurtosis `γ4`:
`PSR(SR*) = Φ((SR − SR*) √(T−1) / √(1 − γ3 SR + (γ4−1)/4 SR²))`. The deflated
threshold is the expected maximum of `N` null Sharpe ratios,
`√V ((1−γ) Φ⁻¹(1 − 1/N) + γ Φ⁻¹(1 − 1/(N e)))`, with `V` the variance of the
trials' Sharpe ratios (`1/max(1, T−1)` when there is no measurable dispersion) and γ
the Euler–Mascheroni constant. With one trial DSR = PSR.

The annualized Sharpe is `√252 · SR`. The trial count is rounded down and
clamped to at least 1. PSR and DSR are NaN when `T < 2` or
`1 − γ3 SR + (γ4−1)/4 SR²` is not positive. Kurtosis is the non-excess
fourth standardized moment.

**Null twin.** The same strategy and rule on surrogate markets with the
directional structure removed: a stationary block bootstrap of demeaned log
returns (mean block 5) or random sign flips of demeaned returns. The p-value
is `(1 + #{null at least as good as observed}) / (successful runs + 1)` in the
claim's direction: `null ≥ observed` for `gt` and `gte` rules, `null ≤ observed`
for `lt` and `lte`.

*Options.* `samples` (default 200) is clamped to 10–2000 and `blockSize`
(default 5) to 1–60; both are integers. The method defaults to
`block-bootstrap`. Without an explicit seed, the seed is the first 16 hex
digits of the canonical hash of `{config, method, blockSize}`, with the
configuration as given and `blockSize` after clamping. An empty string is an
explicit seed.

*Generator.* The seed string becomes an unsigned 32-bit state: start at
2166136261 and, for each UTF-16 code unit `u`, set
`h = ((h xor u) · 16777619) mod 2³²`. The generator is mulberry32. All
arithmetic is modulo 2³² and shifts are logical; each draw is

```text
state = state + 0x6D2B79F5
t = (state xor (state >> 15)) · (state or 1)
t = t xor (t + (t xor (t >> 7)) · (t or 61))
draw = (t xor (t >> 14)) / 2³²
```

*Draw order.* One generator serves the whole null twin. Samples run in order,
and within a sample the assets are drawn in universe order, each over all its
bars (including those outside the claim's window) before the next asset.

*Surrogates.* From the `n` log returns of consecutive closes, subtract their
mean (summed left to right).

- `sign-flip`: one draw per return, in order; the demeaned return is negated
  when the draw is below 0.5.
- `block-bootstrap`: the first position is `floor(draw · n)`. After taking
  each demeaned return, draw again: below `1 / blockSize`, a new block starts
  at `floor(draw · n)` with one further draw; otherwise the position advances
  by one, wrapping from the last return to the first. These draws also follow
  the last return taken.

The first surrogate close is the first observed close, and each next close is
the previous one times `exp(return)`. Surrogate bars have
open = high = low = close; dates and volumes are kept. A series with fewer
than 3 bars is used unchanged and draws nothing.

*Results.* `observed` is the unrounded metric of the claim's own run:
`net_return` and `max_drawdown` in percent, `sharpe` as is. If that run fails,
there is no null twin. A surrogate run that fails counts in `failedSamples`
and is left out of the null values. `nullPassRate` is the share of null values
that meet the rule, or 0 if there are none. Comparisons use unrounded values;
`nullValues`, `pValue` and `nullPassRate` are then rounded to 4 decimals.

**Vault.** A preregistration fixes claim, rule, protocol, windows and data
policy, and is hashed. Windows MUST begin after the preregistration is
created; the hash MUST be anchored publicly before the sealed period; runs
reaching into the sealed period are refused; the vault opens only after the
period has passed in real time and only for a preregistration that hashes to
the committed value.

**Verdict.** `inconclusive` if the baseline failed, made no trades, or any
perturbation failed to compute. Otherwise, scope `all`: `survives` if every
perturbation passes, `fragile` if some do, `rejected` if none do; scope `any`:
`survives` if any passes, else `rejected`.
