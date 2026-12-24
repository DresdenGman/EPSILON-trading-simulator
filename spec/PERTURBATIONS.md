# Perturbations

A perturbation is `{ id, label, edits[] }`. Edits of several categories form a
joint perturbation. Every edit applies to the **baseline** configuration.

Validation rules:

- `edits` MUST contain at least one edit; an empty `edits` list is rejected.
- Every edit's `category` MUST be one of the eight categories below. An
  unknown category is rejected with an error naming the bad value.
- A `cost` edit MUST set at least one of `fee`, `slippage`, `minFee`.
- An edit that fails validation causes its perturbation to be recorded as
  failed, which makes the field verdict `inconclusive` (stability is
  incomplete). Valid edits that do not change the result are not rejected.

| Category | Edit | Effect |
|---|---|---|
| cost | `fee?`, `slippage?`, `minFee?` (multipliers 0–1000) | multiply the baseline value |
| timing | `lag` (integer 0–20) | add bars of signal delay |
| window | `shiftDays` (integer, ±730) | shift start and end |
| universe | `narrow-half` or `drop` + `symbol` | keep the first ⌈N/2⌉ / remove one symbol |
| tail | `model` jump/gev/pareto/simple, `probability`, model params, `seeds`, `quantile` | seeded shocks to closes |
| scenario | `events[]` `{code, start, days, impactPct}` | scripted moves |
| regime | `template` GFC-2008 / COVID-2020 / TECH-2021, `anchor?` | template events from the anchor |
| custom | `label`, `rationale`, `overrides`, `events?`, `registeredAt`, `registrationHash` | registered config overrides |

## Shocks

An event's `impactPct` is the **total** move, spread geometrically over the
symbol's bars inside `[start, start + days − 1]`: daily shock
`(1 + impactPct/100)^(1/k) − 1`. `code` `ALL` hits every symbol. Shocks on the
same date compound. Shocks rescale all later prices of the series (each daily
shock is floored at −95%); the first bar is unchanged.

Tail shocks are drawn per symbol and date inside the run window from a fresh
CPython-compatible Mersenne Twister seeded with the string
`EPSILON-tail-v1:{model}:{seed}:{symbol}:{date}` (string seeding as CPython
`random.Random(str)`). The first draw decides an event (`random() <
probability`); the size follows the model (see the reference implementation).
A tail perturbation runs `seeds` paths; the reported run is the one at the
given quantile of the rule metric ordered from worst to best for the claim,
and carries a `distribution` (min, median, max).

## Custom perturbations

`registrationHash` is the canonical SHA-256 of the edit without the hash. A run
MUST fail a custom perturbation whose hash does not match or whose
`registeredAt` is later than the run start.

## Field

A field runs the baseline, every perturbation and a buy-and-hold reference
row on the same universe and window. The reference row is never part of the
verdict. Standard set v1 (`epsilon-1..5`) keeps comparability with evidence v2.
