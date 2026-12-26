# Game engine

Keep the engine deterministic given its inputs and injected randomness. Paths below are relative to this package's `src/` unless noted.

## Choose the owner

- Use relative imports and Zod only at runtime. Do not depend on React, Cloudflare, Node, network, storage or logging.
- Keep `platform/` independent of `games/`. Share mechanics through platform modules, not game-to-game imports or generic root `engine`, `models`, `protocol` or `resolvers` directories.
- Expose game APIs via `games/<id>/public`. Check package exports and `platform/__tests__/architecture.contract.test.ts` before adding entrypoints.
- Keep the catalog and registry exhaustive over `GAME_TYPES`. Follow `new-game` for registration.
- The Worker supplies the command seed. In new or changed game command decisions, derive randomness deterministically from `context.randomSeed` with `createSeededRng` and stable purpose labels. Never use `Math.random`. `secureRng` remains in Avalon and Forehead game starts and in product helpers such as `rollXp`; do not copy it into other command decisions or rewrite those call sites without an approved change.

## Changing state

1. Update the strict `state/parseState.ts` shape, its `satisfies Complete<...>` check and the invariant checker in `state/normalize.ts` (werewolf: `domain/state/normalize.ts`).
2. Bind game identity and parser in `state/codec.ts`. Validate exact snapshot keys, matching `gameType`, `revision` and state via `GameStateCodec`. Reject incompatible persisted data.
3. Parse seat-keyed rosters with `parseRoomRoster` in `platform/room/roster.ts`. Do not add a nullable seat array.
4. Define restart behavior per field in the reducer. Preserve werewolf `boardNominations` on restart.
5. Keep settlement on `decideSettleCountdownArm` in `platform/room/settleCountdown.ts`. Do not add manual finish or another countdown.

## Changing commands

- Put shared seat commands and reasons in `platform/protocol/`. Handlers return domain `StateAction` values and outcomes, not platform effect IDs or `sideEffects`.
- Build and parse `RoomCommandResult` only through `platform/protocol/commandResult.ts`: a commit carries a snapshot and outcome; a rejection carries a reason.
- For durable commands, validate the game, round, step or batch being answered. Reject stale scope and test replay across restart or round change. Same-scope duplicates must be no-ops or rejected as already done. See the web rules for eligibility.
- Keep `SYNC`/`SYNC_RESULT`, `COMMAND`/`COMMAND_RESULT` with matching `commandId`, `STATE_UPDATE` and `INBOX_HINT` consistent across clients and Worker. Do not add presence. Share timing through `platform/realtime/keepalive.ts`.

## Werewolf roles and played nights

Apply [product scope](../../AGENTS.md#werewolf-product-scope) before planning actions. Start in `games/werewolf/roles/`.

- Declare one role's card, rules, actions and resolution in its `defineRole` module. Read declarations in flow code, not role-ID branches. See `roleOwnership.contract.test.ts`.
- Register definitions in `index.ts`, shared steps in `roleSteps.ts` and execution positions in `nightStepOrder.ts`. Let `nightPlan.ts` build the runtime registry. Do not maintain parallel tables.
- Explain each blocked key in the status line, not on the key. Name the remaining key when only one is available.
- Add reachable command scenarios in `games/werewolf/__tests__/boards/nightScenarios.ts` for every introduced situation: use/skip, each blocked reason, fear, conversion, target swap, bottom cards and nights with or without an attack where applicable.
- A reached step is not proof all its branches were played. Check the actual actor, targets, private views, resolution, deaths, announcements and review.
- For any narrated game, use `platform/steps/__tests__/catalogueKit.ts` and [reviewed text](../../AGENTS.md#reviewed-text). Replace placeholder steps and play formal scenarios before reviewing the candidate.

## Verification

Run relevant Vitest selectors together and build the engine using the root commands. The editor/test configuration and standalone build use different strictness settings; one does not replace the other.
Include affected architecture, registry, roster, capability, deadline or settlement contracts. For roles and presets use the matching skill's scenario and UI checks.
