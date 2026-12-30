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

## Membership file

A membership file is a separate CSV that lists when symbols enter and leave a
universe. It is not part of the `DataPack` format or its hash. `parseMembershipCsv`
reads it and `membersAsOf` resolves it. The engine applies the events only when a
caller passes them to `runEngine`, as [ENGINE.md](ENGINE.md#point-in-time-membership)
specifies; evidence artifacts do not use or record them yet. See
[UNIVERSE.md](UNIVERSE.md) for the draft contract on real historical coverage.

The header is `date,symbol,action`, followed by one event per row:

| Column | Accepted value |
|---|---|
| `date` | calendar date as `YYYY-MM-DD` |
| `symbol` | uppercase, starts with a letter, then letters, digits, `.` or `-`, up to 10 characters |
| `action` | `in` (enters) or `out` (leaves), lowercase |

- An event takes effect on its date: a symbol is a member on its `in` date and
  is no longer a member on its `out` date.
- Rows may be in any order. A symbol may have only one event per date, and an
  `out` for a symbol that is not a member is an error. A symbol may re-enter.
- A UTF-8 byte order mark, CRLF line endings, blank lines and spaces around
  values are accepted. Quoted values are not.

**No look-ahead:** `membersAsOf(events, date)` uses only events dated on or
before `date`, so later events never change an earlier answer.

[synthetic-membership-001.membership.csv](../cases/packs/synthetic-membership-001.membership.csv)
is an example for the pack
[synthetic-membership-001.json](../cases/packs/synthetic-membership-001.json).
Its symbols and prices are synthetic and its membership is simulated. It does
not cover any real index. The prices of the delisted symbol stop at its exit
date, and no delisting return is modelled.

## CSP-v1

Synthetic claims must start on or after **2020-01-01**, the first available
date. Both dates must be valid `YYYY-MM-DD` dates, with `start` no later than
`end`. A claim that starts earlier is rejected even if part of its window is
available. Warm-up and window shifts may request earlier dates, but no bars
exist before the anchor. The anchor does not apply to user CSV data.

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
