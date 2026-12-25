#!/usr/bin/env bash
set -euo pipefail

repo="repos/$GITHUB_REPOSITORY"
if [[ ! "$CI_RUN_ID" =~ ^[1-9][0-9]*$ || ! "$CI_ATTEMPT" =~ ^[1-9][0-9]*$ || ! "$APPROVED_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Expected CI run ID, attempt and full head SHA" >&2
  exit 1
fi

# An absent environment would otherwise be created without protection by GitHub.
environment=$(gh api "$repo/environments/fork-preview")
if ! jq -e --arg owner "$GITHUB_REPOSITORY_OWNER" '
  [.protection_rules[] | select(.type == "required_reviewers") | .reviewers[] |
    [.type, .reviewer.login]] == [["User", $owner]]
' <<< "$environment" >/dev/null; then
  echo "::error::fork-preview must require the repository owner as its only reviewer" >&2
  exit 1
fi

# Fork workflow_run events can have an empty pull_requests list. The artifact name
# is only a candidate PR number; verify it against GitHub's PR and CI records.
artifacts=$(gh api --paginate "$repo/actions/runs/$CI_RUN_ID/artifacts?per_page=100")
if ! artifact=$(jq -sce --arg attempt "$CI_ATTEMPT" '
  [.[].artifacts[] | select(.expired == false and (.name | test("^fork-preview-[1-9][0-9]*-" + $attempt + "$")))]
  | select(length == 1) | .[0]
' <<< "$artifacts"); then
  echo "::error::Expected one unexpired preview for CI $CI_RUN_ID attempt $CI_ATTEMPT; rerun all CI jobs" >&2
  exit 1
fi
number=$(jq -r '.name | split("-")[2]' <<< "$artifact")
artifact_id=$(jq -r '.id' <<< "$artifact")
if [[ "$number" != "${PR_NUMBER-$number}" || "$artifact_id" != "${ARTIFACT_ID-$artifact_id}" ]]; then
  echo "::error::PR or artifact changed after approval" >&2
  exit 1
fi
PR_NUMBER=$number
pr=$(gh api "$repo/pulls/$PR_NUMBER")
if ! jq -e --arg sha "$APPROVED_SHA" '
  .state == "open" and .base.ref == "main" and .head.sha == $sha
  and .head.repo.id != null and .head.repo.id != .base.repo.id
' <<< "$pr" >/dev/null; then
  echo "::error::Expected an open fork PR into main with the exact reviewed head SHA" >&2
  exit 1
fi

runs=$(gh api "$repo/actions/workflows/ci-pr.yml/runs?event=pull_request&head_sha=$APPROVED_SHA")
if ! run=$(jq -ce --argjson pr "$pr" '
  [.workflow_runs[] | select(.head_repository.id == $pr.head.repo.id
    and .head_branch == $pr.head.ref and .head_sha == $pr.head.sha and .event == "pull_request")]
  | max_by(.run_number) | select((.conclusion == "success" or .conclusion == "failure") and (.id | type) == "number"
    and (.run_attempt | type) == "number")
' <<< "$runs"); then
  echo "::error::The latest PR CI run for the reviewed fork commit must have succeeded" >&2
  exit 1
fi

run_id=$(jq -r .id <<< "$run")
attempt=$(jq -r .run_attempt <<< "$run")
if [[ "$run_id" != "$CI_RUN_ID" || "$attempt" != "$CI_ATTEMPT" ]]; then
  echo "::error::CI $CI_RUN_ID attempt $CI_ATTEMPT superseded by $run_id attempt $attempt" >&2
  exit 1
fi
jobs=$(gh api "$repo/actions/runs/$run_id/attempts/$attempt/jobs?per_page=100")
if ! jq -e '
  def passed($name): [.jobs[] | select(.name == $name) | .conclusion] == ["success"];
  (.jobs | length) == .total_count and passed("ci-gate") and passed("fork-preview-build")
' <<< "$jobs" >/dev/null; then
  echo "::error::Missing successful ci-gate or fork-preview-build for $run_id attempt $attempt; rerun all CI jobs" >&2
  exit 1
fi
# Maintainers can also update a fork branch. Never transfer trust to another pusher.
automatic=$(jq -r --argjson pr "$pr" --argjson ids "$TRUSTED_FORK_USER_IDS" '
  if ($ids | type) != "array" or any($ids[]; type != "number" or . <= 0 or . != floor)
  then error("TRUSTED_FORK_USER_IDS must be a JSON array of positive numeric GitHub IDs")
  else
    ($ids | index($pr.user.id)) != null and
    $pr.head.repo.owner.id == $pr.user.id and
    (.actor.id == $pr.user.id or (.actor.id != null and .actor.id == $pr.base.repo.owner.id))
  end
' <<< "$run")
if [[ -n "${ARTIFACT_ID:-}" && "$automatic" != "$PREVIEW_AUTOMATIC" ]]; then
  echo "::error::Frontend trust changed for PR #$PR_NUMBER; rerun CI" >&2
  exit 1
fi
echo "PR #$PR_NUMBER at $APPROVED_SHA: CI $run_id attempt $attempt, artifact $artifact_id, automatic=$automatic" >&2
echo "pr=$PR_NUMBER"
echo "artifact_id=$artifact_id"
echo "automatic=$automatic"
