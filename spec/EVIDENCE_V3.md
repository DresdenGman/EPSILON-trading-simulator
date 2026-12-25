# Evidence v3

```
format            "epsilon.evidence.v3"
claim, falsification, falsificationRule {metric, operator, threshold, perturbationScope}
strategy          DSL specification (see DSL.md)
config            run configuration
data              {mode, source, adjusted, symbols, fingerprint, timing, notes?}
perturbations[]   as run
runs[]            baseline first, then one record per perturbation
benchmark         buy-and-hold reference row (not a test) | null
verdict           see STATISTICS.md
epsilon           ε* profile | null
surface           survival surface | null
statistics        {deflatedSharpe, trialCount, trialHashes, nullTwin (histogram)} | null
baselineLedger[]  daily ledger of the baseline
lineage           {parent: {evidenceId, artifactHash} | null, root, depth, change}
limitations[]
software          {protocol, engine, commitSha?, sourceState?, sourceFingerprint?}
evidenceId        SHA-256 of all fields above
generatedAt, integrity
artifactHash      SHA-256 of every field except artifactHash and signatures
signatures[]?     Ed25519 over "epsilon.evidence.v3:" + artifactHash
```

## Canonicalization (epsilon-canonical-json-v1)

UTF-8 JSON with no whitespace; object keys sorted by UTF-16 code unit order
(integer-like keys get no special treatment); entries whose value is
undefined are dropped; numbers in ECMAScript `Number::toString` form (shortest
round-trip; `1e+21`, `1e-7`; `-0` as `0`); non-finite numbers are invalid.
`vectors/hash.json` pins the behaviour.

## Identity

`evidenceId` changes only when the evidence changes; `artifactHash` also
covers generation time. A hash shows content was not altered; only a signature
says who vouched for it. A signature is not a review.

## Permalinks

`/e/<artifactHash>` serves a stored artifact; the page recomputes both hashes
in the browser and verifies every signature before showing a verdict.
`/e/<hash>/badge.svg` renders the badge. `/e/<hash>/card.svg` and
`/e/<hash>/card.png` render the same social card for embeds and link previews.
The PNG uses bundled DejaVu Sans fonts. Characters outside their coverage may
appear as missing glyphs. The PNG is immutable for a given artifact hash.
Run `node scripts/generate-evidence-card.ts` from `apps/lab` to regenerate
the synthetic example after intentional card changes. A portable link carries the artifact itself: `e3.` + base64url(gzip(JSON)),
at most 400 000 characters and 4 MB decompressed.

## Lineage

A fork names its parent and states what changed (1–300 characters). `root`
is the first ancestor's evidenceId; `depth` counts generations.

## Evidence v2

v2 artifacts (`epsilon.evidence.v2`) remain verifiable with their own
canonicalization (keys ordered by `localeCompare`), implemented as
`verifyEvidenceV2`.
