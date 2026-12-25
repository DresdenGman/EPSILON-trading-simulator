# Conformance

An engine conforms to EPSILON v3 when it reproduces `vectors/`:

| Vector | Requirement |
|---|---|
| `hash.json` | canonical strings and SHA-256 exactly equal |
| `csp.json` | bars exactly equal (count, first, last, canonical hash) |
| `dsl.json` | values within 1e-9 (relative and absolute); `insufficient-history`, `NaN` and errors exactly; every `invalid` program rejected at parse time |
| `stats.json` | trial counts exactly; Sharpe values, variance, threshold, PSR and DSR within 1e-9 relative or absolute; undefined values encoded as `NaN` |
| `engine.json` | observations, trades, dates, active positions exactly; floating-point values within 1e-9 relative or absolute |
| `field.json` | statuses, change descriptions, trades, distributions, benchmark row and verdict exactly; rounded metrics within 0.0011 |
| `epsilon.json` | per-axis status, `epsilonStar`, `nonMonotonic`, `transitions`, `fragility`, scanned point pass/fail values, `weakest` axis, and `detail` on `breaks` exactly; `bracket` within 1e-5 relative |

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
