# Conformance

An engine conforms to EPSILON v3 when it reproduces `vectors/`:

| Vector | Requirement |
|---|---|
| `hash.json` | canonical strings and SHA-256 exactly equal |
| `csp.json` | bars exactly equal (count, first, last, canonical hash) |
| `null-twin.json` | generator states and values, `method`, `samples`, `blockSize`, `seed`, `failedSamples`, `pValue` and `nullPassRate` exactly; `observed` within 1e-9 relative or absolute; `nullValues` within 0.00011 |
| `dsl.json` | values within 1e-9 (relative and absolute); `insufficient-history`, `NaN` and errors exactly; every `invalid` program rejected at parse time |
| `stats.json` | trial counts exactly; Sharpe values, variance, threshold, PSR and DSR within 1e-9 relative or absolute; undefined values encoded as `NaN` |
| `engine.json` | observations, trades, dates, active positions exactly; floating-point values within 1e-9 relative or absolute |
| `membership.json` | run statuses exactly (error wording may differ); successful runs as for `engine.json`. The Python engine does not support membership events yet, so CI checks this file against the TypeScript engine only |
| `surface.json` | `pass`, `evaluated`, `survivalRate` and nulls exactly, numeric `metric` within 0.00011 |
| `field.json` | statuses, change descriptions, trades, distributions, benchmark row and verdict exactly; rounded metrics within 0.0011 |
| `epsilon.json` | statuses, `epsilonStar`, `nonMonotonic`, `transitions`, `fragility`, breaking `detail`, scanned pass/fail values and `weakest` axis name exactly; `bracket` within 1e-5 relative |
| `perturbations.json` | exact run statuses for edit limits and custom registrations (early, equal, late, invalid timestamp and wrong hash); error wording may differ |

Floating-point tolerances exist because `x**3`, `x**4` and `x**1.5` may differ
in the last bit between math libraries; all other operations are specified in
evaluation order and summation is left to right.

Two engines are checked in CI: the TypeScript reference
(`packages/core`, which also regenerates the vectors and fails on any diff)
and an independent Python implementation (`packages/py`):

```bash
node spec/tools/generate-vectors.ts && git diff --exit-code spec/
cd packages/py && python -m unittest discover -s tests
```
