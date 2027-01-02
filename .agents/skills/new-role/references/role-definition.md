# Runtime role and step definitions

Night execution is declared in one module per role under
`packages/game-engine/src/games/werewolf/roles/`. Read `role.ts`,
`roleSteps.ts`, and a nearby role with similar mechanics before editing.

## Role card copy

- Address the player as 你. Name who acts, who is affected and when. Separate
  outcomes and before/after states; state the win condition for each special camp.
- Match required vs optional actions, target limits and self-selection to the
  declaration. Keep one rule per clause. No strategy or worked examples.
- Describe active abilities without listing other roles' reactions. Describe
  passive effects on the holder, using generic terms unless the interaction is
  intrinsic to the role. Do not enumerate skills inherited without changes.
- For wolves, distinguish meeting the pack from voting with it. State the
  separate step's timing relative to the pack, first-night teammate knowledge
  and the condition for taking over the attack. Check the night plan and
  viewer projection; an earlier step does not imply seeing the pack.
- Check the full text, sections, night hints, board strategy and assistant
  questions together. Confirm wording and rule changes before implementation.

## Role declaration

Use `defineRole` from `role.ts` to declare the role's:

- stable role id and `card` display metadata;
- `traits`, including explicit faction and team;
- runtime `steps`;
- optional night schedule, resources, announcement, and passive death effects;
- optional declarations for rules that reach beyond the role's own step:
  `abilityLockReason` and `wolfAttackLock` (what is said when the role
  locks skills or stops the wolf attack), `conversion` (turning another
  player into a different role), `personalDaytimeView`, and a presence
  declaration (`roles/presence.ts`) such as a bottom-card deck.

The type contract is `WerewolfRoleDefinition`. Step declarations use
`WerewolfRoleStepDefinition`, based on the shared platform
`StepDefinition` and the werewolf-specific step context, facts, results,
and audio.

## Step behavior

- Use the shared platform step-action kinds for seat selection, direct
  actions, viewing information, and card selection. Do not introduce a
  role-specific client interaction model.
- Use helpers from `roles/roleSteps.ts` where they match the rule, such
  as single-target, group-confirm, and card-selection steps. Keep custom
  rules in the role's own module.
- Step resolution records declared facts and results; it does not
  mutate the game state directly. The runtime applies role facts through
  the engine's step pipeline.
- Declare player-facing copy with the shared step-copy helpers and
  role audio with the werewolf audio helpers. Keep user-facing text out
  of ad hoc client branches.

## Registration and order

- Register role modules in `roles/index.ts` in
  `WEREWOLF_ROLE_DEFINITIONS`; genuinely shared steps are registered in
  `WEREWOLF_SHARED_STEPS`.
- Declare step execution order in `roles/nightStepOrder.ts`. `roles/nightPlan.ts`
  assembles the runtime plan from the definitions and this order.
- The role's card (name, icon, description sections, tags) lives in the
  same module; `roles/catalog.ts` serves it to role selection,
  templates, and display.

`roles/__tests__/roleSteps.contract.test.ts` checks the role registry
and representative night behavior. Update its expected role ids when
they change.

What each step shows is recorded from played nights, not from this
test. In `__tests__/boards/`, add a scenario to `nightScenarios.ts` for
every situation the role introduces. Update only intentional outcome
snapshots and generate the separate catalogue candidate:

```sh
corepack pnpm --filter @game-judge/game-engine exec vitest run night1.scenarios -u
corepack pnpm run catalogue:check werewolf-night
```

Follow [catalogue review](../../../../docs/catalogues/README.md) before updating
`__snapshots__/night-steps.catalogue.txt`. Inspect the
list of every status line, hand, confirmation, result, and review
sentence the role adds. `night1.catalogue.integration.test.ts` fails
when a sentence in the role's copy table is shown in no played night.
