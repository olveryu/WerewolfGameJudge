---
name: new-e2e-spec
description: 'Add or change a Playwright functional spec for behavior that requires a real browser. Not for unit tests, contract tests or screenshot-only changes.'
---

# Verify a browser journey

Communicate in Chinese. Use English spec names and test titles. Follow [E2E instructions](../../../e2e/AGENTS.md) for selectors, waits, fixtures and CI evidence.

## 1. Decide whether to add a spec

Apply [test admission](../../../e2e/AGENTS.md#test-admission) before adding cases or devices.

Find the closest existing journey. Update that spec if it covers the flow. Otherwise explain the gap, why a lower-level test cannot prove it, the seat count and setup pattern before creating a file.

## 2. Choose the setup

Use the [fixture and page map](references/helpers-pages.md) and [setup patterns](references/patterns.md):

- Single page → `app`.
- Assigned roles → `setupNPlayerGameWithRoles`.
- Werewolf night → `withSetup` and night-driver. Follow [execution order](../new-role/references/night-step-order.md), checking `NIGHT_STEP_ORDER` in the current engine. Act from each player's own page.

## 3. Exercise visible behavior

Navigate via `gotoWithRetry()` and `waitForRoomScreenReady(page, { entry })`. Mark phases with `test.step()`. Keep mechanics in helpers and assert what each viewer sees and can do.
Follow [server-confirmed actions](../../../e2e/AGENTS.md#server-confirmed-actions) before asserting effects. Do not assert fixed random or clock values. Register a new spec in exactly one CI shard.

## 4. Verify and classify

Run `.agents/skills/new-e2e-spec/scripts/check-e2e.sh .` and `pnpm run test contracts/ciE2eCoverage.contract.test.ts`. Use PR CI for the full run. For diagnosis or explicit acceptance follow [single-spec verification](../../../e2e/AGENTS.md#verify-one-functional-spec) for the changed file only. See [examples](references/rules-and-verification.md).

Report file, branch, SHA, run and conclusion. Mark unpublished or unverified revisions pending. On failure, distinguish a product regression from an intentional flow change, flake or infrastructure issue before editing. Record the exact error rather than loosening a wait.
