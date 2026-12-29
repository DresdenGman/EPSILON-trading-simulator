#!/usr/bin/env bash
# Driver for the EPSILON composite action. Also runnable locally:
#   CLAIMS='packages/action/examples/*.claim.json' FAIL_ON=rejected bash packages/action/run.sh
set -uo pipefail
shopt -s globstar nullglob

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cli="$here/../core/bin/epsilon.ts"
out="${OUTPUT_DIR:-epsilon-evidence}"
summary="${GITHUB_STEP_SUMMARY:-/dev/null}"
mkdir -p "$out"

status=0
verdicts="{"
# shellcheck disable=SC2206
claims=(${CLAIMS:-**/*.claim.json})
{
  echo "### EPSILON evidence"
  echo
  echo "| Claim file | Claim | Verdict | Weakest axis (ε*) | Artifact |"
  echo "|---|---|---|---|---|"
} >> "$summary"

for claim in "${claims[@]}"; do
  [[ "$claim" == "$out"/* ]] && continue
  # Keep the claim's folder so two claims with the same file name get different artifacts.
  rel="${claim#./}"; rel="${rel#/}"; rel="${rel//..\//__/}"
  artifact="$out/${rel%.json}.artifact.json"
  mkdir -p "$(dirname "$artifact")"
  rm -f "$artifact"
  echo "::group::epsilon run $claim"
  node "$cli" run "$claim" --out "$artifact" --fail-on "${FAIL_ON:-}" --summary "$summary"
  code=$?
  echo "::endgroup::"
  if [[ $code -eq 3 ]]; then echo "::error file=$claim::verdict is listed in fail-on (${FAIL_ON})"; status=1
  elif [[ $code -eq 2 ]]; then
    echo "::error::fail-on has an unknown verdict name (${FAIL_ON}); expected survives, fragile, rejected, inconclusive"; status=1
    echo "| ${claim//|/\\|} | — | **could not run** | — | — |" >> "$summary"
  elif [[ $code -ne 0 ]]; then
    echo "::error file=$claim::the claim could not be run"; status=1
    echo "| ${claim//|/\\|} | — | **could not run** | — | — |" >> "$summary"
  fi
  if [[ ($code -eq 0 || $code -eq 3) && -f "$artifact" ]]; then
    verdict="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).verdict.verdict)' "$artifact")"
    verdicts+="$(node -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$claim"):\"$verdict\","
  fi
done

if [[ -n "${VERIFY:-}" ]]; then
  read -r -a verify_patterns <<< "$VERIFY"
  for pattern in "${verify_patterns[@]}"; do
    # shellcheck disable=SC2206
    files=($pattern)
    if [[ ${#files[@]} -eq 0 ]]; then
      echo "::error::verify pattern '$pattern' matched no files"; status=1
      continue
    fi
    for file in "${files[@]}"; do
      if ! node "$cli" verify "$file"; then echo "::error file=$file::evidence artifact does not verify"; status=1; fi
    done
  done
fi

if [[ ${#claims[@]} -eq 0 && -z "${VERIFY:-}" ]]; then echo "::warning::no claim files matched '${CLAIMS:-}'"; fi
verdicts="${verdicts%,}}"
[[ -n "${GITHUB_OUTPUT:-}" ]] && echo "verdicts=$verdicts" >> "$GITHUB_OUTPUT"
echo "verdicts: $verdicts"
exit $status
