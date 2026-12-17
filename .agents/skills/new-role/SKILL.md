---
name: new-role
description: 'Add a werewolf role, full card, applicable first-night actions and assets. Not for a preset of existing roles or a read-only review.'
---

# Add a werewolf role

Read [product scope](../../../AGENTS.md#werewolf-product-scope), [engine instructions](../../../packages/game-engine/AGENTS.md) and [web instructions](../../../packages/web/AGENTS.md). Use `new-board` separately for a preset.

## 1. Agree on the role

Check the [role index](references/role-index.md) against `WEREWOLF_ROLE_DEFINITIONS`. Confirm ID, display copy, faction, team, recognition, checks, abilities, affected roles, assets and unresolved interactions. Do not infer team from faction or require unique short names.

Separate full card text from automated actions. For example, describe a second-night ability but register no placeholder step. For each applicable action, establish timing, target rules, skip behavior, private results and public consequences. The role proposal is the initial assessment of a `deliver-change` task; register only after its approval.

## 2. Define and register

Work under `packages/game-engine/src/games/werewolf/roles/`. Compare a role with similar behavior and follow the [definition guide](references/role-definition.md).

1. Create `<roleId>.ts` with `defineRole`. Supply name, short name, icon, description, sections and tags. The flat description must equal sections joined in render order.
2. Declare actions, resolution and cross-step effects on the role. Use `roleSteps.ts` for genuinely shared behavior. Do not add role-specific branches to shared flow.
3. Add the definition to `WEREWOLF_ROLE_DEFINITIONS` in `index.ts`. Insert new step IDs into `NIGHT_STEP_IDS` in `nightStepOrder.ts` at their [execution positions](references/night-step-order.md). Let `nightPlan.ts` build the registry.
4. Update affected role expectations, client maps, configuration, presentation, shared role/step references and cited totals from the live catalog. Do not add a parallel role table.
5. Follow [narration and art](references/audio-badge-avatar.md). Match runtime audio keys to narration and registered clips. Configure badges; register supplied art, rarity, avatar ID and portrait. Identify missing assets explicitly.

## 3. Prove the interactions

List introduced situations using the [played-night checklist](../../../packages/game-engine/AGENTS.md#werewolf-roles-and-played-nights). Add each reachable case to `nightScenarios.ts`. Assert outcomes for acting, affected and uninvolved viewers. Add focused tests for remaining rules.

Run together with relevant role-specific selectors:

```sh
corepack pnpm --filter @game-judge/game-engine exec vitest run roleOwnership.contract roleCards.contract roleSteps.contract night1.scenarios night1.catalogue
corepack pnpm --filter @game-judge/game-engine run build
```

Run affected web tests and typecheck for client or asset changes. Follow [reviewed text](../../../AGENTS.md#reviewed-text) for `werewolf-night` and any affected election. Ask one blocking question at a time with a recommendation.

Report registered behavior, played cases, asset gaps, catalogue differences and checks in the `deliver-change` delivery. Do not commit unconfirmed copy or interpretations. Independent review applies the `review-werewolf-addition` checklist.
