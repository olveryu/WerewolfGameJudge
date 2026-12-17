---
name: new-board
description: 'Add a werewolf preset board using existing roles, including strategy, playable deals and room UI coverage. Not for adding roles or a standalone game.'
---

# Add a preset board

Communicate in Chinese. Apply [werewolf scope](../../../AGENTS.md#werewolf-product-scope) and the engine and web area instructions.

## 1. Validate the proposed deal

Get the name, category and complete role list. Use the [shared role index](../new-role/references/role-index.md) for orientation and verify IDs in `WEREWOLF_ROLE_DEFINITIONS`. If a role is missing, stop and resolve it through `new-role` first.

Check [preset rules](references/preset-rules.md) and the current template contract:

- No player-count suffix in the name. Check category, one to four wolves and uniqueness of special roles.
- Use `getPlayerCount`, not `roles.length`: `treasureMaster` reserves three bottom cards and `thief` two. Verify `getValidBottomCardDeals`.
- Do not assume every valid board seats twelve. For a different size, resolve coverage expectations before changing the 12-player harness.

The validated deal is the initial assessment of a `deliver-change` task; register only after its approval.

## 2. Register and explain

1. Add the `PRESET_TEMPLATES` entry in `packages/game-engine/src/games/werewolf/domain/models/Template.ts`. Follow category order: villagers, wolves, special wolves/gods, special roles, bottom-card actor last.
2. Add `BOARD_STRATEGY` in `packages/web/src/games/werewolf/components/BoardStrategy/boardStrategyData.ts`. Use the `s` tag with role IDs. Mention every special role and no absent role. Write advice consistent with role cards, not duplicate rules or win rates. Request review of the new copy.
3. Update `EXPECTED_TEMPLATE_NAMES`, both READMEs and the table in `docs/PRESET_BOARDS.md`. Derive totals from the registry. Update `getAll12PBoards` only for its actual population.

## 3. Play the board

Follow [board tests](references/board-test.md). Map the board in `BOARD_TEST_FILE_MAP` in `boardDialogCoverage.ts` and add the matching production-room test. For 12 seats use `<key>.12p.board.ui.test.tsx`.
Run `collectBoardNightScenarios` through `it.each` and `await assertBoardNightScenario(scenario)`. Include `wolfKill`. Do not skip, focus or mock alerts.

The engine plays an ordinary night for every preset. Add role-keyed cases to `nightScenarios.ts` for new interactions. Inspect steps, unavailable reasons, private views, review text, deaths and announcements. Update intentional outcome snapshots only with `vitest run night1.scenarios -u` in the engine package.

## 4. Verify and report

```sh
corepack pnpm --filter @game-judge/game-engine exec vitest run Template.contract night1.scenarios night1.catalogue
corepack pnpm --filter @game-judge/web exec vitest run boardUICoverage.contract boardStrategyData.contract <board-test-file>
corepack pnpm --filter @game-judge/web run typecheck
sh .agents/skills/new-board/scripts/check-new-board.sh .
```

Follow [reviewed text](../../../AGENTS.md#reviewed-text) separately for `werewolf-night`. Explain count changes as well as sentences. Report deal legality, strategy approval, scenarios, UI results and gaps in the `deliver-change` delivery. Independent review applies the `review-werewolf-addition` checklist. Propose uncovered browser journeys before adding specs. Do not call an ordinary night exhaustive coverage.
