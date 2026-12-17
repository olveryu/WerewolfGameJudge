---
name: independent-review
description: 'Read-only review of one exact revision by an agent that did not write it. Use for 审一下 PR, review this PR, fork or unattributed changes, and the review step of deliver-change. Werewolf roles or presets also apply the review-werewolf-addition checklist; this skill never edits, publishes or merges.'
---

# Review one revision

Communicate in Chinese. **Read only.** The reviewer does not edit tracked files, run fixers, publish, delegate, merge or grant approval. Stop and report any unexpected tracked change; do not restore it silently.

## 1. Pin the revision

Record the base, head and tree as full hashes. For a PR verify the current base and head via `gh`. Inspect the actual diff, not a summary. Do not switch, reset or stash another checkout. Mark checks not run if the target cannot be tested safely.

## 2. Arrange the reviewer

The requester arranges a distinct, authorized, non-author reviewer in a fresh read-only context. Give the exact base/head/tree, requirements, invariants, acceptance criteria and relevant project rules, not a desired verdict. Require the approved model if specified and verify it from authorized metadata. If no such reviewer is available, report the blocker; self-review is not a substitute.

## 3. Review

Read every changed file and the interactions it affects. Seek disconfirming evidence rather than confirming the author's account. Check the claims in the assessment, including rollback, mixed-version and failure-signal claims for high risk. For werewolf roles or presets apply the `review-werewolf-addition` checklist item by item.

## 4. Report and stop

Report each finding with severity, `file:line`, reachable failure, impact and evidence. List untested boundaries even when the review is clean. State the reviewed head. The verdict does not authorize merging; adjudication and fixes belong to the requester. A new revision needs a new review.
