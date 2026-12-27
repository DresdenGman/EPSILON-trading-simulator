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
is `(1 + #{null ≥ observed}) / (samples + 1)` in the claim's direction.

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
