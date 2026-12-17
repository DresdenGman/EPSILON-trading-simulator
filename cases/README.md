# Conclusion court cases

Each case is a claim, the rule fixed before the evidence, hashed exhibits, the prosecution's charges, the defence's answers, and a ruling computed from the exhibits by fixed rules (`packages/core/src/court.ts`). Nobody writes a ruling by hand.

| Case | Scope | Exhibits | Ruling |
|---|---|---|---|
| [case-001](court/case-001.json) | market | Recorded Massive snapshot (2026-09-13) · v3 re-trial on synthetic data | claim falls |
| [case-d1](court/case-d1.json) | market | Recorded Yahoo Finance run (2026-09-25) · verdict recomputed from its runs | claim falls |
| [exp-001](court/exp-001.json) | method | Recorded primary and replication snapshots (2026-08-10) · v3 re-trials of both windows | claim stands |

Rules that matter when reading them:

- In a **market** case, synthetic exhibits demonstrate the method and do not count toward the ruling.
- **Recorded snapshots** are transcribed from their dated public records. Their hash covers the transcribed figures; this repository cannot recompute them, and the ruling says so.
- **Claim stands** needs supporting exhibits on at least two independent datasets (distinct fingerprints) and no failing or fragile exhibit. Exhibits that share a dataset count once.
- EXP-001's v3 rule (return ≤ 0 under +$0.01 slippage) specialises the original sign rule to the recorded non-positive baseline, and was written after that baseline was known. The case says so.

`node cases/build.ts` rebuilds every case, every cited artifact in `artifacts/`, and the bundle the web court reads (`apps/lab/data/court-bundle.json`) byte for byte. To file a case, add an entry with the dated source of every exhibit and open a pull request. Filed cases are not edited; new evidence becomes a new case version.
