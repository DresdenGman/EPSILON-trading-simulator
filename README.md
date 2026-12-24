<p align="center">
  <a href="https://epsilonfield.space"><img src="docs/media/v3/hero.svg" alt="EPSILON evidence protocol v3: a claim survives 5 of 5 perturbations, and fees 6.188 times higher break it" width="100%"></a>
</p>

<h1 align="center">EPSILON</h1>
<p align="center"><strong>Build a model. Question its conclusions.</strong><br>
An open evidence protocol that finds the distance at which a trading claim breaks, and keeps the result verifiable.</p>

<p align="center">
  <a href="https://epsilonfield.space">Project site</a> ·
  <a href="https://epsilonfield.space/lab">Open the lab</a> ·
  <a href="https://epsilonfield.space/court">Conclusion court</a> ·
  <a href="#30-seconds-how-far-can-the-assumptions-move-before-the-claim-breaks">30-second start</a> ·
  <a href="#a-guided-tour-of-protocol-v3">Guided tour</a> ·
  <a href="#screenshot-gallery">Gallery</a>
</p>

<p align="center">
  <a href="https://github.com/DresdenGman/EPSILON-protocol/actions/workflows/protocol-ci.yml"><img src="https://github.com/DresdenGman/EPSILON-protocol/actions/workflows/protocol-ci.yml/badge.svg" alt="Protocol CI"></a>
  <a href="https://github.com/DresdenGman/EPSILON-protocol/actions/workflows/lab-ci.yml"><img src="https://github.com/DresdenGman/EPSILON-protocol/actions/workflows/lab-ci.yml/badge.svg" alt="Lab CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-a88cff" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022-4dd9c0" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/runtime%20deps-0-4dd9c0" alt="Zero runtime dependencies in the core">
</p>

A backtest answers *"what return did this strategy make?"* EPSILON asks a harder question: **which assumptions does that conclusion depend on, and how far can each one move before the claim fails?** You state a claim, fix the rule that would reject it *before* any computation, run it through a field of perturbations, and measure **ε\***, the breaking distance on every axis. The result is a content-addressed evidence artifact that any browser can re-verify, fork, sign, prosecute or take to court.

## 30 seconds: how far can the assumptions move before the claim breaks?

```bash
git clone https://github.com/DresdenGman/EPSILON-protocol.git && cd EPSILON-protocol
node packages/core/bin/epsilon.ts quickstart
```

Node 22 or newer, no install, no data, no account. On the deterministic synthetic market it tests one claim (*a 20-day moving-average filter on SPY and QQQ stays profitable after realistic costs*) and searches each assumption for **ε\***, the smallest change that breaks the pre-committed rule:

<p align="center"><img src="docs/media/v3/terminal.svg" alt="Terminal recording of the quickstart: verdict SURVIVES 5/5, epsilon star of fee 6.188 times, null twin p = 0.082, artifact hash" width="100%"></p>

<details>
<summary>The same output as text</summary>

```text
Verdict   SURVIVES · 5/5 perturbations pass the rule
Baseline +9.93% · buy & hold +15.83%

Breaking distance ε* (how far each assumption can move before the rule fails)
  ε*(fee) = 6.188×
  ε*(slippage) not reached — holds up to ×64
  ε*(signal lag) not reached — holds up to +10 bars
  ε*(window shift) = 90 days forward
  ε*(asset removal) not reached — no single removal breaks it
  Weakest axis: fee

Null twin  p = 0.082 (60 block-bootstrap surrogates)
Deflated Sharpe confidence 86.0% over 1 trial(s)
artifactHash 0524f5a0bc4e6bcfb7077d84c48744741b2749b562b47ed9b5f1f9860d7188b6
```

</details>

Read it as: the claim survives every standard stress, but fees about six times higher break it, the strategy trails buy-and-hold, and about 8% of its null twins (the same strategy on resampled markets with the direction removed) did at least as well, so p = 0.082 is weak evidence of an edge. The `artifactHash` is the same on every machine; `epsilon verify` checks it. Synthetic data demonstrates the method; it says nothing about SPY or QQQ. The same profile runs with one click on the [home page](https://epsilonfield.space), and on your own CSV in the [lab](https://epsilonfield.space/lab).

<p align="center"><a href="docs/screenshots/v3/home-quickstart.png"><img src="docs/screenshots/v3/home-quickstart.png" alt="The home page runs the same epsilon star profile in the browser with one click" width="100%"></a><br><sub>The home page computes the identical profile in your browser, with the same artifact hash.</sub></p>

## One pipeline, every surface

<p align="center"><img src="docs/media/v3/pipeline.svg" alt="The EPSILON pipeline: claim, rule, perturbation field, epsilon star, statistics, evidence, challenge" width="100%"></p>

A single function, `investigate()` in [`packages/core`](packages/core/), produces every result in the project. The CLI, the browser worker, the server-side provider route, the court builder and the GitHub Action all call it, so a verdict cannot depend on where it was computed.

| Protocol v3 | |
|---|---|
| **ε\* breaking distance** | Fee, slippage, delay, window and universe axes: coarse scan, then bisection, with non-monotonic axes flagged; a two-axis survival surface. [spec](spec/EPSILON_STAR.md) |
| **Perturbation library** | Cost, timing, window, universe, tail, scenario, regime and registered custom perturbations. [spec](spec/PERTURBATIONS.md) |
| **Statistics** | Trial ledger with deflated Sharpe, null twin, inconclusive verdicts, buy-and-hold row, sealed out-of-sample vault. [spec](spec/STATISTICS.md) |
| **Strategy DSL** | Past-only by construction. The standard library holds the three current strategies and the six earlier implementations (desktop examples and service strategies) rewritten in the DSL; a golden test locks case 001 to the v2 engine. [spec](spec/DSL.md) |
| **Data** | Synthetic CSP-v1, your CSV computed in the browser, hashed open data packs, server-side provider. [spec](spec/DATA.md) |
| **Evidence v3** | `/e/<hash>` permalinks verified in the reader's browser, forks with lineage, Ed25519 signatures, badges, social cards, portable links. [spec](spec/EVIDENCE_V3.md) |
| **Two engines** | TypeScript (`packages/core`) and an independent Python engine (`packages/py`) agree on every conformance vector; CI cross-checks them. [spec](spec/CONFORMANCE.md) |
| **Prosecutor** | Charges against the weakest axis, red-team perturbations to add, natural language to a draft rule you must confirm. |
| **Conclusion court** | Rulings computed by fixed rules from hashed exhibits: [case 001](https://epsilonfield.space/court/case-001), [D1](https://epsilonfield.space/court/case-d1), [EXP-001](https://epsilonfield.space/court/exp-001). [cases/](cases/) |
| **Classroom · crisis** | Assignments with a committed hidden perturbation set and deterministic grading; a forward-only crisis challenge scored and then stress-replayed. |
| **CI** | A GitHub Action that runs claim files and fails the build on the verdicts you choose. [packages/action](packages/action/) |
| **HVP-1** | Preregistered, hashed and sealed for windows in 2027. **Not executed; no result exists.** [hvp/](hvp/) · [vault](https://epsilonfield.space/vault) |

## A guided tour of protocol v3

Every figure in this section is generated from the engine by [`docs/media/v3/build-svgs.ts`](docs/media/v3/build-svgs.ts): no number is typed by hand, and the fee-axis bisection below is replayed with real backtests and checked against the reported ε\*. The figures animate on GitHub; with reduced motion enabled they show their final frame. Screenshots come from a local build of [`apps/lab`](apps/lab/) captured on December 12, 2026; local counters in them are not production statistics.

### 1. ε\*: the breaking distance

A pass/fail verdict hides how close a claim came to failing. ε\* measures it. On each axis EPSILON first scans a coarse grid of multipliers (×1 to ×64 for fees), then bisects geometrically between the last pass and the first fail until the edge is located to four significant figures.

<p align="center"><img src="docs/media/v3/epsilon-search.svg" alt="Animated epsilon star search on the fee axis: coarse scan from times 1 to times 64, then geometric bisection between times 6 and times 8 converging on 6.188" width="100%"></p>

Running the search on all five axes gives the claim's **ε\* profile**. The weakest axis is where a reader should look first; "not reached" means the claim held across the whole scanned range, not that it holds everywhere.

<p align="center"><img src="docs/media/v3/epsilon-profile.svg" alt="Animated epsilon star profile across fee, slippage, signal delay, window shift and asset removal" width="100%"></p>

<p align="center"><a href="docs/screenshots/v3/lab-epsilon.png"><img src="docs/screenshots/v3/lab-epsilon.png" alt="The epsilon star profile as shown in the lab" width="100%"></a><br><sub>The same profile in the lab, with the scanned samples on the right of each row.</sub></p>

### 2. The survival surface: assumptions interact

One axis at a time misses interactions. The survival surface varies two assumptions together (here fee multiplier against extra signal delay), runs a full backtest in each cell and colours it by the rule. Costs and delay are not independent: one more bar of delay can move the breaking fee.

<p align="center"><img src="docs/media/v3/survival-surface.svg" alt="Animated survival surface: fee multiplier against signal delay, 56 percent of 48 cells pass" width="100%"></p>

### 3. Statistics: was it chosen, or merely lucky?

Surviving the stresses is not evidence of skill on its own. Every artifact carries three checks against luck:

- **Buy-and-hold row.** A claim of skill must beat doing nothing on the same universe. Here it does not (+9.93% against +15.83%).
- **Null twin.** The same strategy and rule on block-bootstrap surrogate markets with the drift removed. If its twins meet the rule too, a survives verdict says little.
- **Deflated Sharpe.** Confidence adjusted for every configuration tried in the session, so trying twenty variants and keeping the best is visible in the artifact.

<p align="center"><img src="docs/media/v3/null-twin.svg" alt="Animated null twin histogram: 60 surrogate returns, observed +9.93 percent, p = 0.082" width="100%"></p>

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/v3/lab-statistics.png"><img src="docs/screenshots/v3/lab-statistics.png" alt="Statistics block in the lab: deflated Sharpe confidence and null twin"></a></td>
    <td width="50%"><a href="docs/screenshots/v3/lab-surface.png"><img src="docs/screenshots/v3/lab-surface.png" alt="Survival surface in the lab"></a></td>
  </tr>
  <tr>
    <td><strong>Statistics in the lab.</strong> The lab draws 100 surrogates by default, so its p-value differs from the 60-sample quickstart.</td>
    <td><strong>Survival surface in the lab.</strong> Teal cells pass the rule, orange cells fail it.</td>
  </tr>
</table>

### 4. The lab: from a sentence to evidence

The lab is the full workbench. Type a claim in plain language and EPSILON drafts a machine rule and a strategy, which you must confirm. Then lock the experiment: once locked, the rule cannot change, and the run executes entirely in your browser.

<p align="center"><a href="docs/screenshots/v3/lab-setup.png"><img src="docs/screenshots/v3/lab-setup.png" alt="Lab setup: draft from a sentence, one claim, one rejection rule" width="100%"></a></p>

<p align="center"><a href="docs/screenshots/v3/lab-result.png"><img src="docs/screenshots/v3/lab-result.png" alt="Lab result: the claim, the pre-committed rule, actions to download, sign, publish and share, and the equity paths" width="100%"></a><br><sub>The lab's default field is wider than the quickstart's: eight perturbations, adding a one-bar signal delay, a jump tail and a crisis-regime template. One of them fails, so the claim is rated <em>fragile 7/8</em> here. Each verdict is stated for the field it names.</sub></p>

### 5. The prosecutor

Every artifact is cross-examined. The prosecutor files charges against the weakest axis, the buy-and-hold gap, the null twin and the data mode, then proposes untested red-team perturbations you can add and re-run with one click.

<p align="center"><a href="docs/screenshots/v3/lab-prosecutor.png"><img src="docs/screenshots/v3/lab-prosecutor.png" alt="The prosecutor: the case against this claim, with charges and red-team proposals" width="100%"></a></p>

### 6. Evidence anyone can verify

Publishing stores the artifact under the SHA-256 of its canonical content. Anyone who opens `/e/<hash>` recomputes the hash in their own browser before seeing a number; a tampered artifact is rejected. Artifacts can also be signed with Ed25519, forked with lineage, embedded as badges, or shared as portable links that need no server at all.

<p align="center"><a href="docs/screenshots/v3/published-evidence.png"><img src="docs/screenshots/v3/published-evidence.png" alt="A published evidence permalink" width="100%"></a></p>
<p align="center"><img src="docs/screenshots/v3/published-integrity.png" alt="Verified in this browser: SHA-256 of the canonical content matches both evidenceId and artifactHash" width="100%"></p>

### 7. Two independent engines, one specification

The protocol is a written specification, not just a codebase. A second engine in Python, written separately, must reproduce every conformance vector the TypeScript engine generates. CI fails if they drift apart.

<p align="center"><img src="docs/media/v3/two-engines.svg" alt="Animated conformance table: TypeScript generates and Python reproduces every vector" width="100%"></p>

### 8. The conclusion court

Arguments about a strategy usually end in opinion. The court ends them in a ruling computed by fixed rules from hashed exhibits: a market claim needs at least two independent datasets and no failing exhibit to stand, and synthetic exhibits never count toward a claim about markets. Your browser recomputes every case hash and ruling.

<p align="center"><img src="docs/media/v3/court.svg" alt="Animated court docket: case 001 falls, case D1 falls, EXP-001 stands" width="100%"></p>

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/v3/court.png"><img src="docs/screenshots/v3/court.png" alt="Court docket page"></a></td>
    <td width="50%"><a href="docs/screenshots/v3/court-case-001.png"><img src="docs/screenshots/v3/court-case-001.png" alt="Case 001 ruling, exhibits and arguments"></a></td>
  </tr>
  <tr>
    <td><strong>The docket.</strong> Three cases, each filed with dated, hashed exhibits.</td>
    <td><strong>Case 001.</strong> Ruling, exhibits with their integrity status, and the prosecution and defence arguments.</td>
  </tr>
</table>

### 9. HVP-1: a test sealed before its data exists

The strongest test of a claim is data that did not exist when the claim was made. HVP-1 preregisters a strategy, universe, costs, rule and two windows in 2027, hashes the preregistration and anchors it in a public commit. The provider route refuses sealed dates (HTTP 423) until the windows close in real time. **It has not been executed and no result exists.**

<p align="center"><img src="docs/media/v3/hvp-vault.svg" alt="Animated HVP-1 timeline: anchored December 12, 2026, primary and replication windows sealed through July 2027" width="100%"></p>

<p align="center"><a href="docs/screenshots/v3/vault.png"><img src="docs/screenshots/v3/vault.png" alt="Vault page: sealed before the data exists" width="100%"></a></p>

### 10. Classroom and crisis

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/v3/classroom.png"><img src="docs/screenshots/v3/classroom.png" alt="Classroom: a teacher creates an assignment with a join code and a committed hidden perturbation set"></a></td>
    <td width="50%"><a href="docs/screenshots/v3/crisis-play.png"><img src="docs/screenshots/v3/crisis-play.png" alt="Crisis challenge mid-game: committing exposure day by day"></a></td>
  </tr>
  <tr>
    <td><strong>Classroom.</strong> A teacher publishes an assignment and commits to a hidden set of perturbations by hash. Students answer with evidence, not a return; grading is deterministic and the hidden set is revealed after the deadline.</td>
    <td><strong>Crisis challenge.</strong> Play a historical-shape crash forward one day at a time. Each decision uses only closes through the previous day and cannot be changed afterwards.</td>
  </tr>
</table>

<p align="center"><a href="docs/screenshots/v3/crisis-result.png"><img src="docs/screenshots/v3/crisis-result.png" alt="Crisis result: composite score, then the same decisions replayed under nearby assumptions" width="80%"></a><br><sub>After the game, the same decisions are replayed with higher fees and one or two days of delay. A grade that changes under a day of delay was partly luck of timing.</sub></p>

### 11. In CI

```yaml
- uses: DresdenGman/EPSILON-protocol/packages/action@main
  with:
    claims: "claims/*.claim.json"
    fail-on: rejected,fragile
```

The [GitHub Action](packages/action/) runs claim files with the same engine and fails the build on the verdicts you choose, writing a summary row and the verifiable artifacts for each claim.

## Screenshot gallery

All captured from a local build on December 12, 2026 at 2× resolution. Click any image for full size.

<table>
  <tr>
    <td width="33%"><a href="docs/screenshots/v3/home.png"><img src="docs/screenshots/v3/home.png" alt="Home page"></a><br><sub>Home</sub></td>
    <td width="33%"><a href="docs/screenshots/v3/lab-setup.png"><img src="docs/screenshots/v3/lab-setup.png" alt="Lab setup"></a><br><sub>Lab · setup</sub></td>
    <td width="33%"><a href="docs/screenshots/v3/lab-result.png"><img src="docs/screenshots/v3/lab-result.png" alt="Lab result"></a><br><sub>Lab · result</sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/v3/published-evidence.png"><img src="docs/screenshots/v3/published-evidence.png" alt="Published evidence"></a><br><sub>/e/&lt;hash&gt; permalink</sub></td>
    <td><a href="docs/screenshots/v3/court.png"><img src="docs/screenshots/v3/court.png" alt="Court docket"></a><br><sub>Court · docket</sub></td>
    <td><a href="docs/screenshots/v3/court-exp-001.png"><img src="docs/screenshots/v3/court-exp-001.png" alt="EXP-001 ruling"></a><br><sub>Court · EXP-001 stands</sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/v3/classroom.png"><img src="docs/screenshots/v3/classroom.png" alt="Classroom"></a><br><sub>Classroom</sub></td>
    <td><a href="docs/screenshots/v3/crisis-play.png"><img src="docs/screenshots/v3/crisis-play.png" alt="Crisis challenge"></a><br><sub>Crisis · playing</sub></td>
    <td><a href="docs/screenshots/v3/vault.png"><img src="docs/screenshots/v3/vault.png" alt="Vault"></a><br><sub>HVP-1 vault</sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/v3/status.png"><img src="docs/screenshots/v3/status.png" alt="Status and disclosure"></a><br><sub>Method &amp; disclosure</sub></td>
    <td><a href="docs/screenshots/v3/impact-local.png"><img src="docs/screenshots/v3/impact-local.png" alt="Impact page, local counters"></a><br><sub>Impact (local counters, not production)</sub></td>
    <td><a href="docs/screenshots/v3/lab-prosecutor.png"><img src="docs/screenshots/v3/lab-prosecutor.png" alt="Prosecutor"></a><br><sub>Prosecutor</sub></td>
  </tr>
</table>

---

**Economics · mathematical modeling · open-source research systems**

EPSILON is a quantitative decision lab built by **Dresden E. Goehner**, with open-source contributions. It turns a market idea into an explicit claim, tests nearby assumptions, and preserves the evidence—even when the claim fails.

The project began as a Python trading simulator in the repository's December 2025 records. It has evolved into a public, no-login evidence protocol. The central question is no longer simply **“What return did this strategy produce?”** but **“Which assumptions does that conclusion depend on, and what would make us reject it?”**

| At a glance | |
|---|---|
| **Recognition** | **Third Prize — 2026 Diamond Challenge Semifinal Event (Beijing)**. Regional recognition; not a global placement. [Certificate and provenance](docs/RECOGNITION.md). |
| **Curated resource inclusion** | The 25-minute Assumption Clinic is [included in awesome-quant](https://github.com/wilsonfreitas/awesome-quant/pull/735), merged October 19, 2026. Directory inclusion, not evidence of adoption or validated trading performance. |
| **Current product** | Evidence protocol v3: a claim, a pre-committed rejection rule, a perturbation field, the ε\* breaking-distance profile, statistics, and a verifiable evidence artifact with a permanent link. |
| **Recorded result** | Fixed case 001: baseline **−7.75%**, **0/5** perturbations passing, **Rejected**. A maintainer observation, not an independent reproduction. |
| **Open participation** | Submit a question, attempt a reproduction, challenge an assumption, or adapt the small-group clinic kit. |
| **Feedback → change** | Private participant criticism led to clearer case evidence, better claim judgments, and a precise reproduction boundary. [See the decision and release record](docs/FEEDBACK_TO_CHANGE_LOG.md). |
| **Boundaries** | Educational research; no real-money execution, personalized investment advice, or profitability guarantee. |

**Navigate:** [Problem](#why-this-exists) · [Method](#what-the-instrument-does) · [Evidence](#a-negative-result-worth-preserving) · [Timeline](#development-and-recognition) · [Feedback → change](#feedback-that-changed-the-activity) · [Participate](#help-shape-the-work) · [Architecture](#project-map) · [Run locally](#run-and-verify) · [Limits](#limits-and-next-steps) · [Earlier interface](#earlier-interface-v2)

### Choose your route

| If you want to… | Start here | Then inspect |
|---|---|---|
| See the method in 30 seconds | [Quickstart](#30-seconds-how-far-can-the-assumptions-move-before-the-claim-breaks) | The ε\* profile and the statistics beside it |
| Try the workflow | [Lab](https://epsilonfield.space/lab) | Draft, lock, run, publish, prosecute |
| Check documented cases | [Conclusion court](https://epsilonfield.space/court) · [Fixed case 001](docs/REFERENCE_CASE.md) | Exhibits, hashes, rulings, and limitations |
| Offer a question or criticism | [No-login participation page](https://epsilonfield.space/participate) or [Discussion #8](https://github.com/DresdenGman/EPSILON-trading-simulator/discussions/8) | Private receipt for site submissions; public thread for GitHub discussions |
| Use it with a group | [Classroom](https://epsilonfield.space/classroom) · [Assumption Clinic kit](docs/community/ASSUMPTION_CLINIC.md) | Worksheet, scope, consent, and outcome-recording guidance |
| Review or extend the implementation | [Architecture](docs/PRODUCT_ARCHITECTURE.md) · [Specification](spec/) | Source, verification commands, and contribution guidance |

## Why this exists

A backtest is an argument built on choices: assets, dates, signal timing, fees, execution assumptions, and a rule for judging the result. A convincing curve does not make those choices reliable.

EPSILON connects three disciplines:

| Discipline | Its role in the project |
|---|---|
| **Economics** | Make frictions and decision constraints explicit: costs, execution, and the question being measured. |
| **Mathematics** | Specify a rejection rule and compare outputs under controlled perturbations. Distinguish local sensitivity from a general robustness claim. |
| **Systems engineering** | Keep the claim, inputs, computation, provenance, software identity, and exported result connected. |

This is a system for inspecting a conclusion, not an AI oracle for predicting markets.

## What the instrument does

```text
Define a claim and a rejection rule (or draft them from a sentence, then confirm)
               ↓
Run the baseline against a perturbation field (eight families)
               ↓
Search each axis for ε*, the smallest change that breaks the rule
               ↓
Check the result against buy-and-hold, a null twin and the deflated Sharpe
               ↓
Publish → /e/<hash> → verify, sign, fork, prosecute, take to court
```

1. **Define:** strategy (standard library or DSL), universe, dates, costs, delay and the rejection rule, before running.
2. **Stress:** the standard field tests higher fees, higher slippage, a shifted window, a reduced universe and a joint stress; the catalogue adds delay, jump tails, crisis regimes, scenarios and registered custom perturbations.
3. **Measure the distance:** ε\* per axis says how much room the claim has, not only whether it passed.
4. **Inspect:** a survives verdict sits beside buy-and-hold, a null-twin p-value and a deflated Sharpe that counts every trial in the session. A result that cannot be computed is inconclusive, never a pass.
5. **Publish and challenge:** a content-addressed artifact that any browser re-verifies; forks keep their lineage.

### Four data modes, never interchangeable

| Mode | What it means | What it does not establish |
|---|---|---|
| **Synthetic (CSP-v1)** | Deterministic market for learning and testing the method; identical in both engines. | Anything about real tickers. |
| **Your CSV** | Computed entirely in your browser; the file never leaves it. The artifact records its fingerprint. | The origin or adjustment of the file. |
| **Open data pack** | A manifest and hashed CSV files. | More than the pack's own documentation states. |
| **Provider** | Server-side adjusted daily bars, subject to configuration, access and limits. | Real-time execution, redistribution of raw data, or a profitable strategy. |

A failed provider request is never replaced with synthetic data. The +30-day shifted window overlaps the baseline: it is a sensitivity test, **not independent out-of-sample validation**. Out-of-sample validation is what the [HVP-1 vault](hvp/) is for.

[Method and system disclosure](https://epsilonfield.space/status) · [Reproduction instructions](docs/REPRODUCIBILITY.md) · [Build and evidence identity](docs/RELEASE_IDENTITY.md)

## A negative result worth preserving

**Fixed historical case 001 — maintainer observation recorded September 13, 2026**

| Configuration / outcome | Record |
|---|---|
| Universe and strategy | SPY / QQQ; Momentum (2%) |
| Baseline dates | September 1, 2025–February 27, 2026 |
| Rejection rule | Reject unless net return is positive in all five predefined perturbations |
| Baseline net return | **−7.75%** |
| Perturbations passing | **0 / 5** |
| Verdict | **Rejected** |

The baseline was already negative. This is **not** a profitable strategy overturned by stress testing, a proof that all momentum fails, or an external reproduction. Its value is that the inputs and unfavorable result remain inspectable.

With a negative baseline, the fee ×5 and slippage ×5 perturbations only add cost and cannot turn the return positive, so two of the five failures follow by construction from the baseline (see the [perturbation design note](docs/REFERENCE_CASE.md#perturbation-design-note)).

**[Inspect case 001, the source record, and reporting template →](docs/REFERENCE_CASE.md)**

## Development and recognition

Dates below describe documented milestones, not undocumented inception dates. [Full timeline and source links](docs/PROJECT_HISTORY.md).

| Date | Milestone | Evidence |
|---|---|---|
| **December 9, 2025** | Python desktop simulator: order handling, performance metrics, and equity curves. | [Source record](https://github.com/DresdenGman/EPSILON-trading-simulator/commit/fc81b85) |
| **January–February 2026** | EPSILON branding, web presentation, and reorganized strategy/analysis modules. | [Branding commit](https://github.com/DresdenGman/EPSILON-trading-simulator/commit/9e06432) |
| **March 2026** | **Third Prize, Diamond Challenge Semifinal Event (Beijing).** Event scheduled March 7; award certificate emailed March 13. | [Original certificate and context](docs/RECOGNITION.md) |
| **June 14, 2026** | FastAPI/PostgreSQL and Next.js full-stack implementation. | [Source record](https://github.com/DresdenGman/EPSILON-trading-simulator/commit/9579fc9) |
| **August 10–13, 2026** | Quantitative decision lab: hypotheses, experiments, public documentation, and evidence records. | [Source record](https://github.com/DresdenGman/EPSILON-trading-simulator/commit/0560eac) |
| **August 30–September 2, 2026** | Current evidence instrument: baseline plus perturbations, export, historical-data path. | [PR #15](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/15) |
| **September 7–13, 2026** | Contributor-led checks/reporting improvements, fixed case, build identity, reproduction guidance, and English-language cleanup. | [PR #22](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/22) · [#23](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/23) · [#24](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/24) · [#26](https://github.com/DresdenGman/EPSILON-trading-simulator/pull/26) |
| **September 25, 2026** | Private feedback prompted clearer case figures, claim-review choices, and independent-recomputation guidance on the live activity. | [Feedback-to-change record](docs/FEEDBACK_TO_CHANGE_LOG.md) · [Live activity](https://epsilonfield.space/participate) |
| **October 19, 2026** | The Assumption Clinic worksheet was included in awesome-quant's “Reproducing Works, Training & Books” section. External directory inclusion, not measured educational impact or software validation. | [Merged PR #735](https://github.com/wilsonfreitas/awesome-quant/pull/735) · [Inclusion record](docs/RECOGNITION.md#awesome-quant-resource-inclusion) |

<details>
<summary><strong>View the Diamond Challenge certificate</strong></summary>

The certificate names Dresden Goehner and states “THIRD PRIZE.” The organizer's March 13, 2026 email to Team EPSILON establishes the Beijing event context. The certificate itself does not print a date or location. This recognition does not establish endorsement of later software versions or trading performance.

<img src="apps/lab/public/evidence/diamond-challenge-2026-beijing-third-prize.jpg" alt="Certificate awarding Dresden Goehner Third Prize in Diamond Challenge" width="480">

</details>

## Feedback that changed the activity

Participant criticism is useful only if readers can see what decision followed it. Recent private submissions identified three practical problems: `0/5` hid the already-negative baseline and individual stress results; the activity blurred “unsupported” and “contradicted”; and it did not clearly distinguish a hosted rerun from an independent recomputation.

The [live activity](https://epsilonfield.space/participate) now displays the baseline and all five recorded returns, defines four evidence judgments, and states the reproduction boundary. The new answer choice passed a regression test alongside earlier submissions. The [feedback-to-change log](docs/FEEDBACK_TO_CHANGE_LOG.md) records each theme, decision, verification, release, and remaining limitation without publishing private responses. This is a documented product correction—not proof of learning, unique participant counts, or independent validation.

## Help shape the work

**You do not need to write code to contribute.** Start with a backtest conclusion you do not fully trust.

| Contribution | Smallest useful first step | Where |
|---|---|---|
| **Bring a question** | State the claim, what worries you, and an optional public example. | [Discussion #8](https://github.com/DresdenGman/EPSILON-trading-simulator/discussions/8) · [Question guide](docs/community/BRING_A_QUESTION.md) |
| **Try the fixed case** | Report agreement, a mismatch, or a blocked attempt. | [Case 001](docs/REFERENCE_CASE.md) |
| **Challenge the method** | Identify a specific assumption or unsupported inference. | [Issue templates](https://github.com/DresdenGman/EPSILON-trading-simulator/issues/new/choose) |
| **Host a short clinic** | Use the worksheet with a small group; discuss which conclusion the evidence supports. | [Assumption Clinic kit](docs/community/ASSUMPTION_CLINIC.md) |
| **Improve the software** | Propose a scoped correction and a verification path. | [Contributing](CONTRIBUTING.md) |

**First-round goal:** work through three concrete questions in public, with a documented result or blocker and an opportunity for the questioner to respond. This is a proposed pilot, not a claim that three cases or teaching sessions have already happened. Questions outside the instrument's scope may become documented limitations rather than promised features.

Do not post API keys, brokerage credentials, personal account data, or material you lack permission to share. Participation requires no star, endorsement, or favorable review.

### How progress is counted

Repository stars and forks indicate **attention**, not beneficiaries. Anonymous browser sessions are not distinct people. Server-completed configurations are not automatically independent reproductions. Public feedback, resulting changes, and external reuse require separate evidence.

[Live impact record](https://epsilonfield.space/impact) · [Feedback-to-change log](docs/FEEDBACK_TO_CHANGE_LOG.md) · [Independent review log](docs/INDEPENDENT_REVIEW_LOG.md)

We distinguish **planned → submitted → reviewed → tested → changed → independently reused**, with links where available. EPSILON records are not combined with other projects' contacts, participants, or outcomes.

## Project map

```text
packages/core/     The engine (TypeScript, no runtime dependencies) and the `epsilon` CLI
packages/py/       Independent Python engine, cross-checked against spec/vectors
packages/action/   GitHub Action: run claim files in CI, fail on chosen verdicts
spec/              Protocol specification and conformance vectors
apps/lab/          The web product: React 19 / Vinext on Cloudflare Workers + D1
  app/             /, /lab, /e/<hash>, /court, /classroom, /crisis, /vault, /impact, /status, APIs
cases/             Conclusion-court cases and the artifacts they cite
hvp/               HVP-1 preregistration and its sealed vault
docs/              Method, reproduction, history, recognition, community guides
tools/             Repository text guard
archive/           Earlier implementations, frozen at tag legacy-v1:
  backend/ website/   Earlier FastAPI and Next.js implementations
  trading/ ui/ ...    Original Python desktop simulator
```

The earlier implementations stay in `archive/`, frozen at the `legacy-v1` tag; they are not separate current products. [Architecture](docs/PRODUCT_ARCHITECTURE.md) · [Documentation index](docs/README.md)

## Run and verify

Prerequisites: **Node.js 22.18+ and npm**, plus **Python 3.10+** for the Python engine and the teaching lab. Per-area check commands are in [CONTRIBUTING.md](CONTRIBUTING.md#development-checks).

```bash
node packages/core/bin/epsilon.ts quickstart                 # the 30-second profile
node packages/core/bin/epsilon.ts run packages/action/examples/ma20-synthetic.claim.json --out a.json
node packages/core/bin/epsilon.ts verify a.json              # v3 and v2 artifacts
node packages/core/bin/epsilon.ts prosecute a.json           # the case against the claim
```

```bash
cd apps/lab
npm ci
npm run dev
```

The lab requires no user account. Provider mode needs the server-side configuration described in the [reproduction guide](docs/REPRODUCIBILITY.md). Never place provider secrets in client code or public issues.

```bash
(cd packages/core && npm ci && npm test && npm run typecheck)
node spec/tools/generate-vectors.ts && git diff --exit-code -- spec/
(cd packages/py && python3 -m unittest discover -s tests)
(cd apps/lab && npm run check && npm run build)
node cases/build.ts && node hvp/seal.ts
node docs/media/v3/build-svgs.ts && git diff --exit-code -- docs/media/v3
python3 tools/check_english.py
```

Checks cover the golden case-001 equivalence with the v2 engine, cross-engine conformance, signal timing, execution costs, perturbations, ε\* search, statistics, rule evaluation, hashes and signatures, court rulings, classroom grading, the HVP seal, build identity, and request/telemetry boundaries. Passing tests establish implementation behavior—not independent empirical validation. [Archived Python/web instructions](docs/legacy/REPRODUCIBILITY_PRE_INSTRUMENT.md).

## Limits and next steps

**Current limits:** a finite, named perturbation catalogue; ε\* is the nearest break found by a bounded search, not a global boundary; overlapping windows; provider-dependent historical access; social cards are SVG, which some platforms do not render; no proof of general robustness; no personalized advice or live-money trading.

**Next-stage goals, not completed outcomes:**

- Execute HVP-1 after its sealed windows close in real time (not before July 2027), under the preregistered rules.
- Work through the first three scoped community questions.
- Follow up on the first feedback-led correction, and publish a second one when a new, consent-safe challenge warrants it.
- Pilot a short assumption clinic and record what participants actually did.
- Make a session reusable by another host and document any confirmed reuse separately.

These goals focus on useful, inspectable work rather than treating visibility as validation.

## Earlier interface (v2)

These captures show the **v2 instrument interface**, taken locally on September 18, 2026, before protocol v3 added the ε\* profile, statistics, court, classroom, crisis and vault pages. They are kept as a record of the project's evolution, not as the current product. The lab there is in deterministic demonstration mode: positive values illustrate the interface, not observed returns. [Capture notes](docs/screenshots/current/README.md).

<table>
  <tr>
    <td width="50%"><a href="docs/screenshots/current/interface-tour.mp4"><img src="docs/screenshots/current/lab-evidence.png" alt="Play the v2 interface slideshow"></a></td>
    <td width="50%"><a href="https://github.com/DresdenGman/EPSILON-trading-simulator/releases/download/v2.0.0/epsilon-decision-lab-30s.mp4"><img src="docs/media/epsilon-demo-30s/epsilon-decision-lab-30s-poster.jpg" alt="Play the historical August 2026 EPSILON product film"></a></td>
  </tr>
  <tr>
    <td><strong>▶ v2 interface tour · 30 seconds</strong><br>Six screenshots in a silent slideshow: overview, setup, evidence, timeline, disclosure, and impact.</td>
    <td><strong>▶ Original product film · 30 seconds</strong><br>The August 2026 v2.0 presentation, preserved to show the project's evolution.</td>
  </tr>
  <tr>
    <td><a href="docs/screenshots/current/lab-setup.png"><img src="docs/screenshots/current/lab-setup.png" alt="v2 experiment configuration"></a></td>
    <td><a href="docs/screenshots/current/timeline.png"><img src="docs/screenshots/current/timeline.png" alt="v2 development timeline and regional recognition"></a></td>
  </tr>
</table>

Video posters are links to MP4 files; if a browser downloads the file instead of playing it, open it in a video player.

![The original desktop simulator: portfolio, order entry, and price chart in one window](screenshots/main_interface.png)

The first version was a Python desktop simulator — portfolio, order entry, and price chart in one window (captured early 2025). Further captures of the earlier versions are kept in [screenshots/](screenshots/), and the earlier code is frozen in [archive/](archive/) at the `legacy-v1` tag.

<details>
<summary>Historical media and release assets</summary>

The [August 2025 v2.0 film](https://github.com/DresdenGman/EPSILON-trading-simulator/releases/download/v2.0.0/epsilon-decision-lab-30s.mp4), [release notes](https://github.com/DresdenGman/EPSILON-trading-simulator/releases/tag/v2.0.0), and [earlier screenshots](docs/screenshots/) document an earlier interface, not the current product. Dated launch materials should be checked against today's method and limitations before reuse.

</details>

## Credit, citation, and license

Created and maintained by **Dresden E. Goehner**. Contributor work remains credited through the original commits and pull requests. Methodological criticism, failed attempts, and negative findings are welcome.

For citations, use [CITATION.cff](CITATION.cff) and identify the exact revision or release used. **MIT license**; see [LICENSE](LICENSE).
