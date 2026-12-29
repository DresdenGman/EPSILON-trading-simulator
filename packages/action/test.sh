#!/usr/bin/env bash
# Regression test: claims with the same file name in different folders must not share an
# artifact, and a claim that could not be run must not get a verdict or a stale artifact.
#   bash packages/action/test.sh
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
mkdir -p "$work/a" "$work/b"
cp "$here/examples/ma20-synthetic.claim.json" "$work/a/trend.claim.json"
echo '{ broken' > "$work/b/trend.claim.json"
cd "$work" || exit 1
GITHUB_STEP_SUMMARY="$work/summary.md" GITHUB_OUTPUT="$work/output.txt" CLAIMS='*/trend.claim.json' FAIL_ON=rejected \
  bash "$here/run.sh" > run.log 2>&1
code=$?
fail=0
check() { if ! eval "$2"; then echo "FAIL: $1"; fail=1; else echo "ok: $1"; fi; }
check "the job fails because one claim could not be run" '[[ $code -eq 1 ]]'
check "the claim that ran has its own artifact" '[[ -f epsilon-evidence/a/trend.claim.artifact.json ]]'
check "the broken claim has no artifact" '[[ ! -f epsilon-evidence/b/trend.claim.artifact.json ]]'
check "the verdicts output lists only the claim that ran" 'grep -qx '"'"'verdicts={"a/trend.claim.json":"survives"}'"'"' output.txt'
check "the summary has a row for the claim that could not be run" 'grep -q "^| b/trend.claim.json | — | \*\*could not run\*\*" summary.md'

GITHUB_STEP_SUMMARY="$work/summary-unmatched.md" GITHUB_OUTPUT="$work/output-unmatched.txt" \
  CLAIMS='none/*.claim.json' FAIL_ON=rejected VERIFY='missing/*.artifact.json' \
  bash "$here/run.sh" > "$work/verify-unmatched.log" 2>&1
verify_code=$?
check "an unmatched verify glob fails the job" '[[ $verify_code -eq 1 ]]'
check "the error names the unmatched verify pattern" 'grep -qF "matched no files" "$work/verify-unmatched.log" && grep -qF "missing/*.artifact.json" "$work/verify-unmatched.log"'

GITHUB_STEP_SUMMARY="$work/summary-matched.md" GITHUB_OUTPUT="$work/output-matched.txt" \
  CLAIMS='none/*.claim.json' FAIL_ON=rejected VERIFY='epsilon-evidence/a/*.artifact.json' \
  bash "$here/run.sh" > "$work/verify-matched.log" 2>&1
matched_code=$?
check "a matching verify glob passes" '[[ $matched_code -eq 0 ]]'
exit $fail
