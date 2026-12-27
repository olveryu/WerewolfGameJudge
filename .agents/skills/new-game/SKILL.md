---
name: new-game
description: 'Start a new playable party game or resume its unfinished integration from the generated report. Covers design, generation, gameplay, evidence and independent review. Not for routine game maintenance, werewolf roles or presets.'
---

# Build a new game

Communicate in Chinese. Read the affected area instructions. For design only, stop after the proposal.

**Resuming integration:** match the game's report to the checkout. If missing or ambiguous, clarify the starting point. Never regenerate an existing game. Resume at the [first unfinished step](#3-complete-the-integration-report), checking its prerequisites and any changed decisions. Open the relevant wiring sections as needed, not the generator walkthrough.

For room work, start with [shared ownership](../../../docs/room-shell-contract.md#ownership-and-visual-baseline) and the affected surfaces. Use the [acceptance checklist](../../../docs/room-shell-contract.md#new-game-acceptance-checklist) to map owners before implementation and verify coverage before completion.

## 1. Agree on the design

Separate sourced rules, confirmed choices and open proposals. Resolve missing requirements before generation. Keep the design document with the PR and update it when behavior or copy changes.

| Decision   | Specify                                                                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Entry      | Name, one-line pitch, player range and default, setup, lobby, configuration, registration and directory visibility                                                 |
| Play       | Core loop, rounds, phases, commands with inputs, outputs, permissions and failure copy, timing, timeouts and bot behavior                                          |
| Outcome    | Exact scoring, ranking, end conditions, terminal settlement unit, reward policy and amounts                                                                        |
| Statistics | Facts and owners, units, denominators and zero display, timestamp precision, missing history, backfill, payload and D1 changes, visibility delay and cache refresh |
| Delivery   | Feature profile, word supply, change points, alternatives, risks, test plan and go-live conditions                                                                 |

Do not invent wins, metrics or restrictions on starting, participation, identity or visibility. Cite the rule, contract or confirmation for each restriction. Reward eligibility is not a start gate. Preserve platform host takeover and host-controlled bot seats. Ask before changing behavior for implementation convenience.

### When a mock is requested

Follow [mock-to-production guidance](../../../docs/game-ui-mock-design.md). Use `packages/web/preview/` with production pages, shared components and offline scenarios. Explain checklist exclusions. Build reusable components with props, callbacks, tokens and accessible names.

Confirm the mock before promotion. Reuse its components, action flow, titles and button names; obtain approval for deviations. Use shared start/reset/clear-seat builders, `Stepper`, `PanelDialog` and public information components.

After generation, extend the real preview registered in `previewGames` via `createPreviewRoomLink`, engine scenarios and per-user projections. Remove mock copies and compare against confirmed screenshots. Preview evidence does not replace behavior tests.

Use [UI design](../ui-design/SKILL.md) from the first mock through [visual acceptance](../ui-design/SKILL.md#verify-the-result). Keep generation, registration and release decisions in this workflow.

## 2. Generate once

Keep the shared guide and configuration surfaces in the generated room. Check [player art direction](../../../docs/DESIGN.md#player-art-direction) in both guide entries, configuration, overlays and empty states before sign-off.

Choose every [feature](references/capabilities-and-report.md#feature-profile-and-derived-capabilities) explicitly. The generator derives capabilities and behavior tests; its [command example](references/generator.md#command) is not a default. Guided narration alone does not create a night. For a library pass each approved `--word-category <id>=<name>`; do not invent categories.

Document approved reasons for disabling bots, statistics or rewards. Statistics require rewards. Distinguish the generator profile from the final reward calculation.

Check [generator preflight](references/generator.md). Fix invalid arguments before writing. On schema refusal inspect the replayed schema and follow [Worker migration rules](../../../packages/api-worker/AGENTS.md#d1-migration-checklist); do not overwrite registrations. Review generated SQL against current requirements. If formatting fails after writing, fix the generated files in place.

## 3. Complete the integration report

Keep the generated report. Address all nine steps in order and all requirements in the generated design skeleton. Record implementation and verification or an explicitly approved reason for exclusion. Do not edit expectations to hide missing wiring.

1. **Compare behavior before coding.** For every existing game sharing a mechanic, compare per-seat drafts during takeover, media caching, pending inputs, drawing, typed answers, voting, timed stages, word selection and deduplication as applicable. Record the reused module or justified difference per row.
2. **Implement gameplay.** Follow [skeleton and wiring](references/skeleton-and-wiring.md). Resolve every `TODO(gameplay)`. Extract shared behavior and move both games onto it, as with `useSeatDrawingDraft`. Do not copy another game. Verify privacy, gameplay, ended screen and review.
3. **Wire capabilities.** Implement before changing declarations and contract rows. For narrated nights replace placeholders, play formal command scenarios and follow [reviewed text](../../../AGENTS.md#reviewed-text) for `<gameId>-night`. Generated registration is not an approved baseline.
4. **Settle and measure.** Follow [statistics and settlement](references/skeleton-and-wiring.md#statistics-and-settlement). Use post-terminal state. Count frozen humans before authorship filtering. Do not infer completion from minimum humans or `xpSettled`. Test abort, expiry, replay and restart separately. Keep legacy effects reward-only; reject malformed v2 payloads.
5. **Verify registration and launch.** Follow the [registration checklist](references/registration-checklist.md). Check statistics, rewards, directory visibility and go-live separately. Use `new-e2e-spec` only for deliberate browser coverage; real player contexts are required.

### If the game uses a word library

Registration seeds only the game, not the supply tables. Ship the supply migration, `GAME_WORD_GAMES` change and all adapters together. Seed `word_games` and initial `word_categories` from the approved list; D1 owns subsequent categories.

Check every `GameWordGame` map, supply flags, workflow bindings, generated Env types, submissions, editorial/publication/provider, dealing and admin. Use catalog labels. Only shared draw pools need `word_draw_index`, `word_draw_ordinals`, the word table's `draw_ordinal` and maintenance triggers.

## 4. Verify before delivery

Apply [scene reuse and test admission](../../../e2e/AGENTS.md#test-admission) first. Use PR CI for full coverage. For diagnosis or active acceptance follow [browser verification](../../../packages/web/AGENTS.md#visual-approval) and prefer [Playground](../../../docs/game-ui-mock-design.md#本地预览与清单) for supported offline scenes. Check mobile layout, private views, actions across viewer switches and reset. Record gaps. Mobile quality checks do not replace formal screenshot comparisons or separate baseline approval.

Use real IDs and paths. Add affected contracts, changed-file lint and format checks. For generator changes run `corepack pnpm run test scripts/new-game.test.mjs`. CI also runs the audio, night and combined real-project checks; diagnose locally with `corepack pnpm run test:integration`.

```sh
.agents/skills/new-game/scripts/check-new-game.sh .
corepack pnpm exec tsc --noEmit
corepack pnpm --filter @game-judge/web run typecheck
corepack pnpm --filter @game-judge/api-worker run typecheck
corepack pnpm --filter @game-judge/game-engine run test games/<gameId>/ engineSkeleton.contract gameRegistry.contract phaseDeadlineVariants.contract capabilities.contract
corepack pnpm --filter @game-judge/api-worker run test games/<gameId>/ games/__tests__/catalog.test.ts
corepack pnpm --filter @game-judge/web run test games/<gameId>/ roomReview.contract roomGuidanceMatrix.contract revealArtCoverage.contract homeProductionFilter.contract
corepack pnpm run test contracts/architecture.contract.test.ts contracts/ciE2eCoverage.contract.test.ts contracts/d1Catalog.contract.test.ts contracts/d1MigrationRules.contract.test.ts contracts/revealArtOwnership.contract.test.ts
corepack pnpm run knip
```

Audit the integration report, preview checklist and sibling comparison row by row. Require `file:line`, a test name or browser evidence per applicable row. Missing evidence means unfinished work.

Before claiming completion or opening a PR, obtain a fresh read-only adversarial review from an authorized agent that did not implement the game. If unavailable, report the blocker; self-review cannot substitute. Give the reviewer the exact base, head and any uncommitted changes. Require severity, location and impact. Fix findings or resolve their disposition with the user, then rerun affected checks. Do not carry sign-off to a changed candidate.

Report generation command, capabilities, decisions, dispositions, migration costs, evidence and remaining blockers. Include them in any requested PR. After merge verify main CI before closing.
