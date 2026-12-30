# Point-in-time universe membership

**Draft.** The engine can apply membership events
([ENGINE.md](ENGINE.md#point-in-time-membership)); the records, coverage
window, provenance and evidence fields below are not implemented.
This contract is a proposal for issue #20.
It does not change the v3 engine, artifact schema, data packs or existing
evidence hashes. It defines evidence needed before a historical universe can
be described as point-in-time, not a membership data provider.

## Why the contract matters

Choosing today's surviving symbols and applying them to earlier dates can
introduce survivorship and look-ahead bias. A list of securities, or the
presence of price bars, does not establish historical membership. Membership
is a fact about a defined universe at a date; it is distinct from tradeability,
availability of an observation and the identity of a security.

Without membership events, the engine uses the common-date intersection of all
symbols in the run, as specified in [ENGINE.md](ENGINE.md). A symbol beginning
or ending inside the requested window can silently shorten the sample. This may also hide
missing observations for otherwise eligible members. The contract does not
change that behavior; it identifies a limitation to disclose.

The existing [membership event helper](../packages/core/src/membership.ts)
can resolve an as-of symbol set from supplied entry and exit events, and
`runEngine` can use those events to select members. Neither establishes
historical coverage or source provenance. This draft complements the helper rather
than introducing a second runtime resolver.

## Membership records

A membership assertion has the following fields:

| Field | Meaning |
|---|---|
| universe | Stable name or identifier of a specific index or chosen historical universe, including provider where relevant. |
| symbol | Symbol as it was known at the relevant date, with exchange or other disambiguator if necessary. Preserve original identifiers rather than retroactively renaming data. |
| effectiveFrom | First covered date on which membership is established, ISO 8601 calendar date, inclusive. |
| effectiveTo | First date after the covered membership interval, exclusive. Null is allowed only for membership still open within separately stated coverage; it does not assert unlimited future membership. |
| source | Public provenance for the assertion, with source link or independently verifiable reference and relevant effective-date information. |
| retrievedAt | UTC date on which the source was retrieved. |

Each record is interpreted within a declared coverage window
`[coverageFrom, coverageTo)`; coverage bounds are explicit ISO dates. A
record clipped to the coverage window is not a claim about when membership
originally began or ended. A source event effective before a trading
session's opening takes effect on that date. If only the date is known and
the decision time could precede its effective instant, membership at that
decision is unknown. Preserve the source's time and calendar convention.

For the same universe and security, conflicting overlapping assertions,
ambiguous symbol reuse, unknown effective dates and gaps in reliable coverage
MUST NOT be resolved by guessing. A complete snapshot or a known prior
snapshot plus sufficient effective changes may establish membership; a
partial change-only fixture does not establish the complete index.

Membership must be evaluated at the decision's actual information cutoff,
not merely at the date of the return being measured. In the current engine,
the decision uses information through the prior close (or earlier with
lag). An announcement first available after that cutoff cannot establish
membership for that decision, even if it is effective during the return
period. If the source timing cannot establish availability by the cutoff,
treat membership as unknown for that decision. The `retrievedAt` date
describes research provenance, not when an event was publicly announced.
Keep publication and effective timing separate in source metadata, and do
not use retrospective revisions as if they were known earlier.

## Distinct events and observations

| Event | Proposed rule | Example (illustrative, not fixture data) |
|---|---|---|
| Delisting | Terminate membership when the universe provider establishes removal, not merely when prices stop. Preserve historical observations and any unknown exit outcome. Do not infer a sale price. | If AAA leaves a universe effective 2025-04-01, the interval ends on that date; the missing close on March 31 is not a zero return. |
| Symbol change | Bind both dated symbols to the same security only when a reliable identifier or source establishes continuity. Keep the original symbol intervals and source. | OLD becomes NEW effective 2025-05-15. OLD applies through May 14; NEW applies beginning May 15. Do not assign NEW prices to OLD history without evidence. |
| Merger | End the disappearing security's interval when the source establishes it, and represent successor membership separately. Never assume a merger implies continuation or membership of the survivor. | X merges into Y on June 2; Y's membership is evaluated from its own record, not inferred from X. |
| Suspension | Do not infer deletion; membership may continue while tradeability is unavailable. Record the suspension separately and do not fabricate fills or observations. | BBB remains a member on July 10 but trading is suspended. Membership is known; trading on that date is not established. |
| Missing observation | Treat a missing price bar as an observation gap, not evidence of non-membership, delisting, a zero return or a synthetic fill. | CCC is a verified member on August 7, but no bar exists. The input is incomplete for any calculation requiring that bar. |

## Unknown membership and existing runs

A future run claiming **point-in-time universe coverage** MUST fail
validation for a decision date where required membership cannot be
established. It must also reject conflicting records rather than assume
membership from prices. This fail-closed rule prevents a retrospective
survivor set from being marketed as a historically verified universe.

An explicitly requested diagnostic run MAY still use the current static
universe and intersection behavior, with the visibly different label
`static-universe: historical membership unverified` and declared missing
coverage. It must not be compared as if it had point-in-time coverage.
A present-day ticker list MUST be labeled
`present-day constituents: survivorship/look-ahead risk`; knowing its
retrieval date does not establish earlier membership.

Known membership with missing observations remains a separate data-quality
failure. No prices, delisting returns, merger consideration or suspension
fills should be synthesized merely to make the calendar complete.

## Future evidence v3 placement

The [Evidence v3](EVIDENCE_V3.md) `data` object could optionally contain a
`universeMembership` object, with universe identifier, declared coverage,
status, records or a canonical record-set fingerprint and source references.
It belongs in data provenance because it constrains symbol selection and
date coverage. The existing data price fingerprint is not a membership
fingerprint. Final record representation and canonical fingerprinting
require agreement before implementation.

If the information is unknown, omit `data.universeMembership` (do not add
null or an empty object to historical artifacts). Existing v3 artifacts and
cases are unchanged; the proposal does not recompute any existing hash.
Future artifacts including the optional field would naturally bind it
through the normal evidence/artifact hash rules. Existing `data.notes` and
`limitations` can communicate current static-universe limitations without
pretending a new field is implemented.

## Public-source change fixture

[universe-change.json](fixtures/universe-change.json) contains only the two
affected symbols for the S&P 500 constituent change effective before the
market opened on December 21, 2020. The source is the December 11, 2020
[S&P Dow Jones Indices announcement](https://press.spglobal.com/2020-12-11-Tesla-Set-to-Join-S-P-500-100-Apartment-Income-REIT-to-Join-S-P-MidCap-400),
which states that TSLA replaces AIV in the S&P 500. This is not a full
index list and does not contain prices.

| Calendar date | Members among the two fixture symbols |
|---|---|
| 2020-12-20 (day before change, non-trading day) | AIV |
| 2020-12-21 (effective before open) | TSLA |

The fixture intentionally clips membership to these two calendar days;
neither start nor end implies a security's complete membership history.
