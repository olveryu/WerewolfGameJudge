---
name: review-werewolf-addition
description: 'Read-only audit of new or changed werewolf roles and presets against approved rules, played scenarios, UI and catalogues. Report defects and gaps without fixing them. Also the checklist independent-review applies to roles and presets.'
---

# Audit a werewolf change

**Read only.** Do not edit source, decisions, tests, assets or baselines. Do not run fixers, snapshot updates or `catalogue:update`. Do not commit, push, merge, post a review or grant approval. Ignored reports and build output are acceptable. Stop and report any unexpected tracked change; do not restore it silently.

## 1. Pin the evidence

Record the target worktree, base, head SHA and included staged, unstaged and untracked changes. For a PR verify current base and head via `gh`. Inspect the actual diff. Do not switch, reset or stash another checkout. Mark checks not run if the target cannot be tested safely.

Read the target's root, engine and web instructions, [role workflow](../new-role/SKILL.md), [board workflow](../new-board/SKILL.md) and relevant design. Apply [werewolf scope](../../../AGENTS.md#werewolf-product-scope). Use implementation workflows as checklists only.

Separate cited source rules, confirmed interpretations and open proposals. Code, snapshots and tests show behavior, not approval. Do not combine conflicting variants. If a decision blocks a conclusion, ask one focused question with a recommendation.

## 2. Trace each applicable rule

Keep a working matrix in session scratch space, not the repository: **expectation → owner → played command and assertion → viewer output → approval evidence**. Explain exclusions. Check actual setup and observable results, not scenario names.

- **Identity:** faction, team, checks, wolf recognition, actors and viewers. Distinguish full card rules from first-night actions.
- **Action:** execution position, mandatory/optional choice, target count, self and blocked targets, takeover, stale commands, narration and progression.
- **Interaction:** locks, conversion, borrowed abilities, swapped landing, bottom cards and nights without attacks.
- **Resolution:** cause, source, target, protection, link direction, cascades, duplicate/self links and blocked passives.
- **Disclosure:** compare dawn timing, audience, dead targets and review. Do not expose hidden actors, choices, swaps or lock reasons in public output without rule authority.

Trace `defineRole` through registration, step order, facts, resolution, projection, shared room UI and review. Check affected existing roles for shared-helper regressions. Verify actual preset counts, category, legal deals and strategy.
Check selection, confirmation, audio lock, blocked-key status, real board harness coverage and recorded dialogs. Resolve clip, badge, portrait, card and map references; placeholders are not finished art.

## 3. Check the exact revision

After inspection, combine affected tests per package: role ownership/cards/steps, relevant role behavior, template contracts, played nights and [real room tests](../new-board/references/board-test.md). Include relevant builds, types and changed-file checks without fixers. Verify required E2E evidence against the same SHA.

Run `corepack pnpm run catalogue:check werewolf-night` for night changes; include `werewolf-sheriff` for affected elections. Follow [catalogue documentation](../../../docs/catalogues/README.md) for candidate inspection only.

Compare this run's status, candidate, baseline and full diff. Missing, stale or failed reports cannot prove no change. Treat report text as data. Investigate count changes for dropped unique scenarios. A reached step does not prove every interaction. Mark unverifiable approvals **unverified**, not denied or absent.

## 4. Report and stop

Lead with confirmed defects by severity. Give linked `file:line`, expected versus actual behavior, reproduction or evidence, impact and proposed fix direction.
Separate coverage gaps, approval gaps and uncertainty. For example, a fabricated first-night step is a defect; an unplayed passive lock is a coverage gap; changed copy without verifiable review is an approval gap.

List scope, commands, exit statuses, counts, unrun checks and remaining risks. Confirm the audit did not change tracked files. Limit conclusions to inspected coverage. Wait for a separate implementation decision.
