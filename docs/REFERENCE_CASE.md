# Fixed historical case 001

Purpose: let another person attempt the same explicitly specified experiment and report agreement, disagreement, or failure. This is a reproducibility entry point, not a winning strategy or an independent validation result.

Source of truth: [`historical-sensitivity-001.json`](../apps/lab/data/cases/historical-sensitivity-001.json). Inputs were fixed before this case's first recorded run. This is not an independently timestamped preregistration, blind experiment, or proof the developer had never seen these markets. There is no expected numerical result or required favorable verdict.

In protocol v3 this case is on file in the conclusion court as [`cases/court/case-001.json`](../cases/court/case-001.json) ([web view](https://epsilonfield.space/court/case-001)), alongside a v3 re-trial of the same configuration on synthetic data that, by rule, does not count toward a ruling about markets. The golden test `packages/core/tests/golden-case-001.test.ts` proves the v3 engine reproduces the v2 engine on this configuration exactly.

| Input | Fixed value |
|---|---|
| Universe, in order | SPY, QQQ |
| Strategy | Momentum (2%): long a symbol when its return from the close 20 bars back to the prior close (19 trading-day intervals) exceeds 2%; otherwise flat |
| Baseline window | 2025-09-01 through 2026-02-27 |
| Fee rate | 0.0001 |
| Slippage per share | $0.01 |
| Rule | Net total return strictly greater than 0 in all five perturbations |
| Stresses | Fee ×5; slippage ×5; dates +30d; SPY only; joint fee/slippage/window |

Warm-up data begins 2025-07-18 and the shifted end is 2026-03-29; these dates describe the September v2 run. The v3 instrument loads a wider range (`defaultDataRange` in `packages/core/src/investigate.ts`). Two uncached symbols require two provider requests, not one per stress. Access/shared capacity can still fail. The shifted window overlaps the baseline; it is not out-of-sample replication. Choosing two existing ETFs does not remove selection or survivorship bias.

### Perturbation design note

Fee ×5 and slippage ×5 only increase execution cost. They leave positions and
gross returns unchanged, so their net return can only be equal to or lower than
the baseline's. When the baseline net return is already at or below zero, these
two perturbations cannot pass the "strictly greater than 0" rule; they fail by
construction rather than by revealing new sensitivity. The window shift (on
its own and inside the joint stress) and the narrower universe can change the
signal path itself; the joint stress also carries the fee and slippage
multipliers, so it is not a pure signal test. Read the 0/5 result
with this in mind: for case 001, two of the five failures follow directly from
the negative baseline.

Planned addition (not yet computed): a buy-and-hold comparison row for the same
universe, window and costs, so the baseline can be read against simply holding
the assets. No such number is reported here until it has been run and recorded
under its own identifier.

## Browser attempt

1. Open [the lab](https://epsilonfield.space/lab). Choose **Server data provider** in the data selector. If that option is disabled, record a blocked attempt rather than substitute a demonstration.
2. Click **Load case 001 configuration**. This fills inputs only. Check the table, then click **Lock & run** once.
3. Confirm historical mode, Massive provenance, and six runs. `survives`, `fragile`, and `rejected` are all reportable. The verdict evaluates five perturbations; inspect the baseline separately.
4. Download evidence. Save the date, complete build metadata, request, data fingerprint, evidence ID, checksum, all metrics, and verdict. Never share provider keys/private information.
5. Report mismatches or concerns in [Discussions #8](https://github.com/DresdenGman/EPSILON-trading-simulator/discussions/8) or an issue. Distinguish using the hosted app, running your own checkout, and independently recomputing from equivalent source data.

For 429, respect `Retry-After`; do not repeatedly submit. For an inaccessible historical window, retain the failure. Changed dates define another case, not successful reproduction of this one.

## Exact API request

`apps/lab/data/cases/historical-sensitivity-001.json` is the fixed v2 input, and the v3 route `/api/evidence/run` rejects it. The v3 route expects a different shape (`rule`, `config`, `strategy`, `perturbations`). Use the browser steps above to run the case.

Raw licensed bars are not returned. Independent recomputation still requires equivalent source data; see [reproduction boundaries](REPRODUCIBILITY.md).

## Report template

```text
Case: historical-sensitivity-001
Role: maintainer check / external hosted attempt / independent local reproduction
Attempted at (UTC):
Status: completed / provider blocked / failed / mismatch
Build commit, source state, source fingerprint:
Data mode, provider, data fingerprint:
Evidence ID and artifact checksum:
Baseline and five perturbation metrics; verdict:
Steps/environment and differences from the fixed request:
What failed or changed my interpretation:
Public artifact or redacted supporting record:
```

Revised inputs require a new identifier. Do not overwrite this case to improve returns. A maintainer's successful run proves the path was exercised, not external or independent confirmation.

## Comparing a result with case 001

Equivalent source data means the same data fingerprint, as `packages/core/src/evidence.ts` already defines it in the artifact's `data` block. A different fingerprint means the data differs, even when the configuration is identical.

A difference in the six results can come from any of these causes:

- **Symbols:** a different universe, or the same symbols in a different order from SPY, QQQ.
- **Date range and warm-up:** different baseline, shifted or loaded dates, or a different warm-up start.
- **Adjusted-close convention:** closes adjusted for splits or dividends in one source and not the other.
- **Corporate actions:** splits or dividends applied differently or missing.
- **Trading calendar and timezone:** different session days, holidays, or date alignment.
- **Missing bars:** a bar present in one source and absent in the other.
- **Data revision:** the provider revised history between the two runs.

A fingerprint covers every loaded bar, so one changed or missing bar changes it. v2 and v3 fingerprints use different schemes and date ranges, so they cannot be compared with each other.

No data fingerprint is publicly recorded for the September 13 run (its data fingerprint is `unavailable`). So today no result can be called a same-data rerun of that run.

| Outcome | Condition | What it establishes |
|---|---|---|
| Blocked attempt | The six returns were not all produced | Nothing about the result; record the blocker |
| Exact same-data rerun | Same fingerprint, this repository's engine, all values match | The procedure repeats on the same data |
| Independent recomputation | Same fingerprint, a separately written engine, all values match | A separate implementation agrees on the same data |
| Mismatch | Same fingerprint, at least one value differs | A disagreement to investigate and report |
| Same-method/different-data check | The fingerprints differ, or one of them is unknown | Only the differences between the two data sets; not a reproduction |

"All values match" means the six net returns are equal at the two decimals shown and the verdict is the same. For a same-method/different-data check, report the six differences and both verdicts, with no numeric pass or fail.

Demonstration run D1 ([`PUBLIC_DATA_DEMONSTRATION_D1.md`](PUBLIC_DATA_DEMONSTRATION_D1.md)) is a same-method/different-data check. It is not a reproduction of case 001.

## First maintainer observation — September 13, 2026

The [maintainer check](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/24#issuecomment-5652344901) returned a net baseline of −7.75%, with 0/5 passing perturbations and a `rejected` verdict. Inputs were not changed after observing that result.

| Field | Value |
|---|---|
| Run timestamp (UTC) | `2026-09-13T08:59:07.269Z` |
| Evidence ID | `b98caf36aebc9443bf598b8004acd67b78fa12651ccdff7cd16cde8568ee7e5f` |
| Artifact checksum | `ee96ae6c5c59ce15aeacf2e130eaad16a9e171bf452a80dbfcc1fdb3e99ac403` |
| Evidence format | `unavailable` |
| Build commit | `ea5c04b9cebf4714185b52bd03601da7cd209a46` |
| Source state | `clean; Sites source repository` |
| Source fingerprint | `a0da2ee9d0c9ecc5f7025619a8ed35b4165d290ac11075c3e38136618fd6d8cd` |
| Data provider | `historical-market-data / Massive` |
| Data fingerprint | `unavailable` |

Whether all six rows came from one data snapshot is not established by the September 13 report. The hash of exhibit 001-A in `cases/court/case-001.json` covers the transcribed figures only and is not the artifact checksum.

The baseline itself already fails. This case therefore does **not** demonstrate a profitable baseline overturned by small assumption changes. It provides a fixed workflow to inspect and reproduce; it is not evidence of independent validation or investment performance. Any later case testing that different question needs its own identifier and protocol, while retaining this result.
