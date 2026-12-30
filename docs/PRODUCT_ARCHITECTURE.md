# Current product architecture (evidence protocol v3)

The repository is a monorepo. One engine, two independent implementations, one product.

| Path | Responsibility |
|---|---|
| `packages/core/` | TypeScript engine with no runtime dependencies: CSP-v1 synthetic market, strategy DSL and standard library, weight engine, perturbation library (8 categories), ε* search and survival surface, statistics (trial ledger, deflated Sharpe, null twin), verdicts, vault, evidence v3 (hashing, lineage, Ed25519 signatures, portable links, badges, cards), prosecutor, court, classroom, crisis and the `epsilon` CLI. Runs in Node 22 and in the browser. |
| `packages/py/` | Independent Python implementation of the engine, DSL, perturbations and verdicts. Exists to cross-check the TypeScript engine against `spec/vectors`. |
| `packages/action/` | Composite GitHub Action: runs claim files in CI, verifies artifacts, fails on chosen verdicts. |
| `spec/` | The protocol specification and conformance vectors that both engines must reproduce. |
| `apps/lab/` | The web product: React 19 through Vinext/Vite on Cloudflare Workers with a D1 database. |
| `cases/` | Conclusion-court cases and the artifacts they cite, rebuilt by `node cases/build.ts`. |
| `hvp/` | HVP-1 preregistration and its sealed vault. |
| `archive/` | Earlier implementations (desktop simulator, website, Python backend), frozen at tag `legacy-v1`. Not deployed. |

## Web surfaces (`apps/lab`)

| Route | Responsibility |
|---|---|
| `/` | 30-second ε* profile on synthetic data, then the project story |
| `/lab` | Claim → rule → strategy (standard library or DSL JSON) → data mode → perturbations and analyses → v3 artifact. Fork, sign, publish, portable link, badge |
| `/e/<hash>` | Permanent link to a published artifact; the reader's browser recomputes its SHA-256 and checks signatures and lineage |
| `/e/view#e3.…` | Portable link: the whole artifact, compressed into the URL fragment; nothing stored on a server |
| `/e/<hash>/badge.svg`, `/e/<hash>/card.svg`, `/e/<hash>/card.png` | Verdict badge and 1200×630 social card for embeds and link previews |
| `/court`, `/court/<id>` | Conclusion court: cases, exhibits, arguments, rulings computed by rule |
| `/classroom` | Assignments with a committed hidden perturbation set; student runs; deterministic grading and gradebook export |
| `/crisis` | Forward-only crisis challenge with the original composite score and a stress replay of the player's decisions |
| `/vault` | HVP-1 preregistration, its hash recomputed in the browser, and the seal status |
| `/impact` | Live protocol-event counts, separated from server-verified use |
| `/status` | Method disclosure and limitations |
| `POST /api/evidence` | Publish a verified artifact (hash and every signature re-checked server-side; content-addressed, insert-only) |
| `GET /api/evidence/<hash>` | Stored artifact and its forks |
| `POST /api/evidence/run` | Provider data mode: fetch adjusted daily bars server-side, refuse sealed HVP windows, return a v3 artifact |
| `/api/impact/*`, `/api/health` | Bounded first-party telemetry; configuration and build identity |

## Four data modes

1. **Synthetic (CSP-v1):** deterministic per ticker and date; bit-identical in TypeScript and Python. A teaching and method instrument, never market history.
2. **Your CSV:** parsed and computed entirely in the browser; the file never leaves the machine. The artifact records its fingerprint, so a reproducer needs the same file.
3. **Open data packs:** a single content-addressed JSON pack file holding the manifest and bars, built from `date,close` CSV files; the pack hash goes into the artifact.
4. **Provider:** Massive adjusted daily bars fetched server-side where the deployment enables it. A failed provider request is an error, never synthetic fallback. Raw licensed bars are not redistributed.

## Computation

Investigations run in a Web Worker (main-thread fallback). The same `investigate()` call powers the CLI, the browser, the server route, the court builder and the Action, so every surface produces the same artifact for the same input. The lab keeps a trial ledger in local storage (a ledger left in session storage by an older version is adopted once) so the deflated Sharpe reflects every configuration tried in that browser.

## Compatibility

`apps/lab/lib/backtest.ts`, `lib/synthetic.ts` and `lib/evidence-contract.ts` are the v2 engine and contract. They are kept so v2 artifacts still verify (`epsilon verify` handles both formats) and so the golden case-001 test can prove the v3 engine reproduces the v2 engine exactly.

## Method boundaries

Perturbations are finite and named; ε* is the nearest break found by a coarse scan and bisection, flagged when an axis is non-monotonic. A survives verdict is local evidence about the tested neighbourhood, not proof of robustness or profitability. User-selected tickers are not a point-in-time universe. Signals use closes through the previous bar (`lag` adds whole bars). Intraday execution, market impact, taxes and borrow constraints are not modelled. Signatures prove who signed an artifact, not that its data or method is sound.

## Evidence and privacy

Claims are processed for computation. Only artifacts that their authors publish are stored, addressed by their hash. The impact ledger stores event names, coarse sources, short detail labels and hashed artifact identifiers, not prices or claims. Browser signals are unverified; only server-completed provider runs and stored artifacts count as verified use.

The [old Dashboard route map](legacy/PRODUCT_ARCHITECTURE_PRE_INSTRUMENT.md) is archived, not a second public product.
