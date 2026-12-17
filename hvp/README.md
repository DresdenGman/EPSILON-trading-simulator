# HVP-1: the first preregistered out-of-sample test

Status: **preregistered and sealed. Not executed. No result exists.**

[`preregistration.json`](preregistration.json) fixes the claim, decision rule, strategy and parameters, costs, timing, data provider and snapshot rule, missing-data policy, windows, strongest counterargument and freeze rule of [docs/HISTORICAL_VALIDATION_PROTOCOL.md](../docs/HISTORICAL_VALIDATION_PROTOCOL.md), with the values that document left open now filled in.

[`vault.json`](vault.json) holds its SHA-256 (canonical JSON, as in `spec/EVIDENCE_V3.md`) and the sealed period, 2027-01-04 through 2027-07-02. Both windows lie entirely after the preregistration was written: nothing can make a past window unseen.

| | |
|---|---|
| Primary window | 2027-01-04 → 2027-04-02 |
| Replication window | 2027-04-05 → 2027-07-02 |
| Strategy | `legacy-service-momentum` (EXP-001), lookback 5, threshold 2%, weight 0.15 per asset, lag 1 |
| Universe · costs | AAPL, MSFT, NVDA · fee 0.01%, minimum $1, $100,000 · slippage $0.010 → $0.020 per share |
| Decision | Sign of net total return, per window: PRESERVED, REVERSED or INCONCLUSIVE |

## How the seal works

- The provider route (`apps/lab/app/api/evidence/run`) refuses any run that reaches into the sealed period (HTTP 423) and redacts sealed bars from everything it loads, until the vault is opened.
- `openVault` in `packages/core/src/vault.ts` opens only after 2027-07-02 has passed in real time, only if the preregistration was anchored before 2027-01-04, and only for a preregistration that still hashes to the committed value.
- `node hvp/seal.ts` fails if `preregistration.json` has changed; CI runs it on every change.

## Anchor

The anchor is the public git commit that first contains `vault.json`. It is recorded with `node hvp/seal.ts --anchor <commit> <ISO time>` in a follow-up commit, and means something only once that commit is publicly visible before 2027-01-04. A git commit time is set by its author; the public push and the hosting service's record are what make it hard to backdate.

## What happens next

Nothing, until real time passes. Do not run the strategy on any bar dated on or after 2027-01-04 before the vault opens. Execution, data download and reporting follow the preregistration exactly; any change is a new protocol version with a new id.
