# EPSILON Python conformance engine

This independent implementation checks whether the [TypeScript reference
engine](../core/README.md) can be reproduced from the [protocol](../../spec/CONFORMANCE.md).
It is a conformance test target only. Use the reference CLI to run claim files.

## Run the checks

From `packages/py/`, use Python 3.10 or later. Only the standard library is required.

```sh
python3 -m unittest discover -s tests
```

The tests read the [committed vectors](../../spec/vectors/) directly.
You can run them without Node.js. If a case fails, compare its inputs and
expected output with the corresponding specification before regenerating anything.

## Coverage

- [Canonical JSON and SHA-256](epsilon_core/canonical.py) and deterministic
  [CSP-v1 synthetic data](epsilon_core/csp.py).
- [Strategy DSL](epsilon_core/dsl.py), [built-in strategies](epsilon_core/stdlib.py)
  and [engine runs](epsilon_core/engine.py).
- [Perturbation fields](epsilon_core/runner.py) and [verdicts](epsilon_core/verdict.py).
- [Deflated Sharpe](epsilon_core/stats.py), including the probabilistic Sharpe
  and expected maximum Sharpe calculations described in [Statistics](../../spec/STATISTICS.md).
- [Null twin](epsilon_core/null_twin.py) surrogates (`block-bootstrap` and
  `sign-flip`) with seeded generators, and the comparison with the observed run
  described in [Statistics](../../spec/STATISTICS.md).
- [Survival surfaces](epsilon_core/surface.py) over two axes, by default fee and lag.
- [Epsilon-star search](epsilon_core/epsilon.py) for the [breaking distance](../../spec/EPSILON_STAR.md)
  along each of the five assumption axes, checked against the
  [reference vectors](../../spec/vectors/epsilon.json).

## Refresh reference vectors

When the reference behavior changes, run the generator from the **repository root**
with Node.js 22.18.0 or a later 22.x release to match CI.

```sh
node spec/tools/generate-vectors.ts
```

The generator runs the TypeScript reference implementation and writes the
fixtures under `spec/vectors/` and the strategy catalog in `spec/stdlib.json`.
Review the diff and rerun the Python checks against the new fixtures.
