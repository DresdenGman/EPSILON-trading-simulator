# EPSILON evidence action

Run EPSILON claims in CI. Each claim file fixes a rejection rule before the run; the action computes the perturbation field and the ε* profile, writes a v3 evidence artifact per claim, adds a table to the job summary, and fails the job on the verdicts you choose.

```yaml
- uses: actions/checkout@v4
- uses: DresdenGman/EPSILON-protocol/packages/action@main   # pin a commit SHA in production
  with:
    claims: "research/**/*.claim.json"
    fail-on: rejected,inconclusive
    verify: "evidence/**/*.artifact.json"
- uses: actions/upload-artifact@v4
  with:
    name: epsilon-evidence
    path: epsilon-evidence/
```


## Inputs

| Input | Default | Meaning |
|---|---|---|
| `claims` | `**/*.claim.json` | Bash globstar pattern of claim files |
| `fail-on` | `rejected` | Comma-separated verdicts that fail the job: `survives`, `fragile`, `rejected`, `inconclusive` (case-insensitive). Any other name stops the run with an error, so a typo cannot disable the gate. Empty never fails on a verdict |
| `verify` | empty | Glob of existing artifacts (v2 or v3) to verify; a matching glob passes, while any mismatch or a pattern matching no files fails the job (an unmatched pattern is named in the error) |
| `output-dir` | `epsilon-evidence` | Where artifacts are written, one per claim, at `<output-dir>/<claim path without .json>.artifact.json` (so `a/trend.claim.json` becomes `a/trend.claim.artifact.json`) |

Output `verdicts`: a JSON object mapping each claim file to its verdict. A claim that could not be run has no entry and no artifact, and shows as "could not run" in the job summary.

## Claim files

A claim file is the input of `investigate()` in `packages/core`:

```json
{
  "claim": "A 20-day moving-average filter on SPY and QQQ stays profitable after realistic costs.",
  "rule": { "metric": "net_return", "operator": "gt", "threshold": 0, "perturbationScope": "all" },
  "config": { "strategy": "moving-average-20", "start": "2025-01-02", "end": "2025-12-31", "universe": ["SPY", "QQQ"], "fee": 0.0005, "slippage": 0.01 },
  "csv": "data/prices.csv",
  "generatedAt": "2026-01-01T00:00:00.000Z"
}
```

- Without `csv` the claim runs on the synthetic CSP-v1 market, which demonstrates the method and says nothing about real tickers.
- `csv` (relative to the claim file) runs on your own daily closes; the artifact records the file's fingerprint. Accepted columns (case-insensitive): `date` plus `close` (or `adj close`), and `symbol` (also `ticker` or `code`) for multi-symbol files. The example above uses SPY and QQQ, so its CSV needs a `symbol` column.
  - A CSV without a symbol column works only for a single-symbol universe: its bars belong to that symbol and the CLI prints `prices.csv has no symbol column; using it as SPY`. A file name that looks like a ticker (uppercase, matching the symbol pattern, e.g. `QQQ.csv` for a SPY claim) that disagrees with the universe is an error rather than a guess, and so is a multi-symbol claim without a symbol column.
  - A symbol column that lacks a symbol of the universe is an error naming the missing and found symbols. All of these errors exit with code 1 and write no artifact.
- Optional: `strategy` (a DSL specification instead of a standard-library id), `perturbations`, `epsilon` (axes, or `false`), `surface`, `nullTwin`.
- A fixed `generatedAt` makes the artifact hash reproducible across runs.

See [`examples/`](examples/). Locally, without GitHub:

```bash
CLAIMS='packages/action/examples/*.claim.json' FAIL_ON=rejected bash packages/action/run.sh
```

Exit codes of `epsilon run`: 0 ran, 1 error, 2 wrong command line (unknown option, missing value, extra file, or unknown verdict in `--fail-on`), 3 verdict listed in `--fail-on`. Code 2 stops before anything runs. Valid verdict names: `survives`, `fragile`, `rejected`, `inconclusive`.
