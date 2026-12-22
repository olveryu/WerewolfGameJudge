#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$PR_NUMBER" =~ ^[1-9][0-9]*$ || ! "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Expected a PR number and a full lowercase commit SHA" >&2
  exit 1
fi

if [[ "$GITHUB_ACTOR" != "$GITHUB_REPOSITORY_OWNER" && ",${PREVIEW_MAINTAINERS:-}," != *",$GITHUB_ACTOR,"* ]]; then
  echo "::error::Only the repository owner or a listed preview maintainer can approve a fork preview" >&2
  exit 1
fi

repo="repos/$GITHUB_REPOSITORY"
pr=$(gh api "$repo/pulls/$PR_NUMBER")
if ! jq -e --arg sha "$APPROVED_SHA" '
  .state == "open" and .base.ref == "main" and .head.sha == $sha
  and .head.repo.id != null and .head.repo.id != .base.repo.id
' <<< "$pr" >/dev/null; then
  echo "::error::Expected an open fork PR into main with the exact reviewed head SHA" >&2
  exit 1
fi

runs=$(gh api "$repo/actions/workflows/ci.yml/runs?event=pull_request&head_sha=$APPROVED_SHA")
if ! run=$(jq -ce --argjson pr "$pr" '
  [.workflow_runs[] | select(.head_repository.id == $pr.head.repo.id
    and .head_branch == $pr.head.ref and .head_sha == $pr.head.sha and .event == "pull_request")]
  | max_by(.run_number) | select(.conclusion == "success" and (.id | type) == "number"
    and (.run_attempt | type) == "number")
' <<< "$runs"); then
  echo "::error::The latest PR CI run for the reviewed fork commit must have succeeded" >&2
  exit 1
fi

run_id=$(jq -r .id <<< "$run")
attempt=$(jq -r .run_attempt <<< "$run")
echo "PR #$PR_NUMBER at $APPROVED_SHA: CI run $run_id, attempt $attempt" >&2
echo "run_id=$run_id"
echo "artifact=fork-preview-$PR_NUMBER-$attempt"
