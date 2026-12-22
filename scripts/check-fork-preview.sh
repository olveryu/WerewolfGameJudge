#!/usr/bin/env bash
set -euo pipefail

if [[ ! "$PR_NUMBER" =~ ^[1-9][0-9]*$ || ! "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Expected a PR number and a full lowercase commit SHA"
  exit 1
fi

if [[ "$GITHUB_ACTOR" != "$GITHUB_REPOSITORY_OWNER" && ",${PREVIEW_MAINTAINERS:-}," != *",$GITHUB_ACTOR,"* ]]; then
  echo "::error::Only the repository owner or a listed preview maintainer can approve a fork preview"
  exit 1
fi

repo="repos/$GITHUB_REPOSITORY"
pr=$(gh api "$repo/pulls/$PR_NUMBER")
if ! jq -e --arg sha "$APPROVED_SHA" '
  .state == "open" and .base.ref == "main" and .head.sha == $sha
  and .head.repo.id != null and .head.repo.id != .base.repo.id
' <<< "$pr" >/dev/null; then
  echo "::error::Expected an open fork PR into main with the exact reviewed head SHA"
  exit 1
fi

runs=$(gh api "$repo/actions/workflows/ci.yml/runs?event=pull_request&head_sha=$APPROVED_SHA")
if ! jq -e --argjson id "$(jq '.head.repo.id' <<< "$pr")" --arg branch "$(jq -r '.head.ref' <<< "$pr")" '
  [.workflow_runs[] | select(.head_repository.id == $id and .head_branch == $branch)]
  | max_by(.run_number) | .conclusion == "success"
' <<< "$runs" >/dev/null; then
  echo "::error::The latest PR CI run for the reviewed fork commit must have succeeded"
  exit 1
fi
