# Contributing to EPSILON

EPSILON welcomes criticism before expansion. The most useful contribution is a result another person can inspect: a reproduction attempt, a methodological challenge, a failing test, or a correction.

## Choose a contribution path

- **Bring a question:** use the [three-prompt question guide](docs/community/BRING_A_QUESTION.md). No code, runtime details, or reproduction artifact is required just to start a discussion.
- **Try a small-group session:** adapt the [Assumption Clinic kit](docs/community/ASSUMPTION_CLINIC.md) and report what actually happened, including blockers.

- **Reproduce a fixed release:** use the Reproduction Report issue form. A mismatch and an inability to complete the procedure are both valid results.
- **Challenge the method:** use the Methodological Challenge issue form or [Falsification Challenge Discussion #8](https://github.com/DresdenGman/EPSILON-trading-simulator/discussions/8).
- **Fix code or documentation:** open an issue first when the change alters the evidence contract, data provenance, execution model, or public claims.

## Evidence standard

For technical reproduction reports and code defects, please include the following when available. Exploratory questions can start with the shorter guide above:

1. the exact release, tag, or commit SHA;
2. your operating system and relevant runtime versions;
3. the command or public workflow you followed;
4. the observed result or failure;
5. the expected result and why;
6. an output file, artifact hash, log excerpt, or screenshot when useful.

Do not include API keys, passwords, private datasets, personal information, or brokerage credentials.

## Integrity rules

- Synthetic results must remain labeled synthetic.
- A sensitivity result is not a profitability, prediction, or general robustness claim.
- Negative and inconclusive results remain part of the public record.
- Do not solicit or coordinate Stars, votes, comments, or endorsements.
- Reviewers are quoted by name only with permission.

## Issue triage

Maintainers process incoming reports as follows:

1. **Label** — each report is labeled to match the form it came in through: `bug` for product defects, `documentation` for documentation corrections, `enhancement` for feature requests, `reproduction` for reproduction reports, and `methodology`/`external-review` for methodological challenges. A report that arrives on the wrong form is relabeled, not closed. Labels that do not exist in the repository are created before use so issue filters stay accurate.
2. **Confirm** — a maintainer reproduces the report or verifies the documentation claim before work begins. Reports that cannot be confirmed are left open with a request for the missing revision, environment, or reproduction detail, and closed only after the reporter is given a clear chance to provide it.
3. **Close** — a report is closed when the fix is merged and verified, when the described behavior is confirmed intentional and documented, or when the report is withdrawn. Every closure states the reason in a comment.
4. **Route** — reproduction mismatches stay on the Reproduction Report form and methodological objections stay on the Methodological Challenge form; product defects, documentation corrections, and feature requests use the forms added for them.

Sensitive content is handled as follows. Reporters must not include credentials, private datasets, personal information, or brokerage details. If credentials or secrets are exposed in a report or its attachments, maintainers ask the reporter to **revoke or rotate the affected credentials immediately**; editing or deleting the text does not invalidate a secret. Where possible, the offending comment or attachment is also removed or hidden, and the incident is noted in the issue so the exposure remains visible to the reporter and reviewers.

## Development checks

Before a pull request, run the checks for the area you changed. For the current web evidence instrument, the public acceptance criteria are a working no-login path, explicit provenance, a pre-specified rejection rule, and an exportable evidence artifact.

You need Node.js 22.18 or newer and npm (`packages/core/package.json`), and Python 3.10 or newer for `packages/py/` and `teaching/` (`packages/py/pyproject.toml`). CI uses Node 22 and Python 3.12. If your system `python3` is older than 3.10, as on macOS, call a newer interpreter such as `python3.12` instead.

The workflows in `.github/workflows/` are the source of truth; the commands below mirror the validation steps, excluding workflow routing, setup, and skip messages. Run them from the repository root. Every pull request runs the protocol and English text checks whatever it changes; the lab check runs when `apps/lab/`, `packages/core/`, `cases/` or `hvp/` change, and the teaching check when `teaching/` changes.

| Area changed | Commands |
|---|---|
| `packages/core/` | `(cd packages/core && npm ci && npm test && npm run typecheck)`<br>`node packages/core/bin/epsilon.ts quickstart --out /tmp/quickstart.json && node packages/core/bin/epsilon.ts verify /tmp/quickstart.json`<br>`node docs/media/v3/build-svgs.ts && git diff --exit-code -- docs/media/v3`<br>Then regenerate the files listed below and run the `spec/`, `cases/` and `hvp/`, and `apps/lab/` rows. |
| `packages/py/`, `spec/` | `node spec/tools/generate-vectors.ts && git diff --exit-code -- spec/`<br>`(cd packages/py && python3 -m unittest discover -s tests -v)` |
| `packages/action/` | `CLAIMS=packages/action/examples/ma20-synthetic.claim.json FAIL_ON=rejected VERIFY='cases/artifacts/*.json' OUTPUT_DIR=/tmp/epsilon-evidence bash packages/action/run.sh` must exit 0.<br>`CLAIMS=packages/action/examples/momentum-synthetic.claim.json FAIL_ON=rejected OUTPUT_DIR=/tmp/gate-check bash packages/action/run.sh` must exit 1.<br>`bash packages/action/test.sh` |
| `apps/lab/` | `(cd apps/lab && npm ci && npm run check && npm run build)` |
| `cases/`, `hvp/` | `node cases/build.ts`, then `git status --porcelain -- cases apps/lab/data/court-bundle.json` must print nothing.<br>`node hvp/seal.ts`<br>`node cases/check-packs.ts`<br>Then the `apps/lab/` row, because the lab bundles both. |
| `teaching/` | `python3 -m unittest discover -s teaching -p test_selection_bias.py`<br>`python3 teaching/selection_bias.py --candidates 100 --seed 20261003 > /tmp/selection-report.json` |
| Documentation only | `python3 -m unittest tools.test_english_text && python3 tools/check_english.py` |

Set `CLAIMS` when you run `packages/action/run.sh` locally: its default `**/*.claim.json` needs bash 4 or newer, and the bash 3.2 that ships with macOS matches no claim files.

### Generated files after an engine change

A change under `packages/core/src/` can change committed output, and CI fails a pull request when that output is stale. Regenerate and commit:

- `spec/vectors/` with `node spec/tools/generate-vectors.ts`. Use Node 22, as CI does: Node 26 changes the last digits of some `skew` and `kurtosis` values in `spec/vectors/engine.json`, and the byte-for-byte comparison then fails.
- `cases/` and `apps/lab/data/court-bundle.json` with `node cases/build.ts`.
- `docs/media/v3/` with `node docs/media/v3/build-svgs.ts`.

`hvp/vault.json` is not regenerated. `node hvp/seal.ts` checks that `hvp/preregistration.json` still matches its sealed hash; a mismatch requires a new protocol version.

## Repository language

Write interface labels, errors, documentation, code comments, and new commit
messages in English. Run `python3 tools/check_english.py` to check tracked text
and filenames for Han characters, including common escaped representations.
The English text CI check runs on pull requests and main-branch pushes.

Review screenshots, PDFs, and videos separately; the text guard does not perform
OCR or inspect audio. Preserve historical commits and original evidence rather
than rewriting history to change old wording. Do not translate another person's
public feedback in place without their permission; provide a labeled translation
if needed.
