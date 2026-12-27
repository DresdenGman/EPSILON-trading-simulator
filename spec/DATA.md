# Data modes

| Mode | Source | Provenance |
|---|---|---|
| `controlled-synthetic` | CSP-v1 (below) | deterministic; never market history |
| `user-csv` | a file parsed in the browser; bars are not uploaded | user's responsibility; fingerprint required for reproduction |
| `open-pack` | content-addressed pack with a manifest | opened only if approved for public use, licensed, and the hash matches |
| `provider` | server-side adapter (e.g. Massive aggregates) | adjusted flag, provider name, retrieval time |

Open-pack evidence notes also include `Universe (stated by the pack author, not verified): ...` from the manifest. This note is provenance context and is not covered by the pack content hash.

**Data fingerprint**: canonical SHA-256 of `{symbol: [[date, close], …]}`.

Build an `open-pack` file from `date,close` CSVs with
`node tools/build-pack.ts --manifest manifest.json --out pack.json AAA=path/a.csv BBB=path/b.csv`.
The manifest JSON holds the `DataPackManifest` fields except `sha256`, which the
script computes with `packHash`. Output is deterministic (sorted keys and
symbols, trailing newline, no timestamps). Rows are validated through
`validateBars` and the built pack is checked with `openDataPack`; when
`approved_for_public_use` is `false`, the pack is still written with a warning
on stderr so it can be staged before approval, while any other failure exits 1
with no output file.

## CSP-v1

Per ticker: `s = int(sha256(ticker)[0:8], big-endian)`; base price
`50 + s mod 250`; drift `((s mod 900) − 450)/10⁷`; base volume
`1 000 000 + s mod 500 000`. From the anchor 2020-01-01, for each weekday `d`
(no holidays), with four independent CPython string-seeded Mersenne Twisters
`CSP-v1:{ticker}:{d}:{gap|return|range|volume}`:

```
open   = close_prev × exp(U_gap(−0.003, 0.003))
close  = open × exp(drift + U_return(−0.018, 0.018))
spread = max(open, close) × U_range(0.002, 0.012)
high   = max(open, close) + spread
low    = max(0.01, min(open, close) − spread)
volume = trunc(base_volume × U_volume(0.75, 1.25))
```

Prices are reported with CPython `round(x, 2)`; the unrounded close carries to
the next day.
