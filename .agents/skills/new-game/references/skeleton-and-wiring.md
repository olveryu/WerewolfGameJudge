# Skeleton and wiring — verified surfaces only

## Engine skeleton: 10 modules

`REQUIRED_MODULES` in
`packages/game-engine/src/platform/__tests__/engineSkeleton.contract.test.ts`
(line 39): `engine.ts`, `public.ts`, `commands/types.ts`,
`domain/decision.ts`, `domain/evolve.ts`, `domain/visibility.ts`,
`state/codec.ts`, `state/parseState.ts`, `state/normalize.ts`,
`state/types.ts`. Registered exceptions only, in
`REGISTERED_EXCEPTIONS` in the same test: werewolf (`domain/evolve.ts`
→ `domain/reducer/gameReducer.ts`, `domain/visibility.ts` →
`domain/playerHelpers.ts`, `state/normalize.ts` →
`domain/state/normalize.ts`, `state/types.ts` →
`domain/protocol/types.ts`) and storyrelay (`domain/visibility.ts` →
`domain/relay.ts`). A deviation is registered as an entry in
`REGISTERED_EXCEPTIONS`; a game with no entry must provide all 10
modules.

Layers: engine (`packages/game-engine/src/games/<game>/`) owns pure
logic and is the sole authority; the worker module owns routes,
`z.strictObject` schemas, and workflows, and writes no gameplay
logic; the client (`packages/web/src/games/<game>/`) renders and reports intent
only. State uses the current strict parser and codec; there is no per-game
state version or persisted-state migration path. Incompatible persisted
state fails parsing.

## Capabilities: wiring first, declaration second

The only declaration site is `capabilities` in the game's `engine.ts`.
To change one: (1) wire or remove the underlying capability, (2)
change the declaration, (3) update the game's expectation row in
`packages/game-engine/src/platform/engine/__tests__/capabilities.contract.test.ts`.
The contract checks declaration against wiring in both directions
(`capabilities.contract.test.ts`, 'game capabilities wiring welds');
changing only one side fails.

## Identity viewing and the test scaffold

Every game supports host-controlled bot seats and host takeover as a platform
baseline; neither is a selectable game feature. The generated base tests keep
bot setup/host actions and confirmed host-only restart covered. When `identity=private`,
the generator derives identity viewing, reveal animation, and bulk bot identity
handling together; do not make those separate opt-ins.

For `night=narrated` or `guidedNarration=narrated`, follow
`scripts/README-audio.md`: add cue text and output
mapping to `scripts/generate_audio_edge_tts.py`, generate and bundle MP3s, and
resolve engine keys through a game-owned `AudioClip` registry/player using the
shared `AudioService`. Supply a `get<Game>PreloadAudio` list (role clips for
board-driven narration, a fixed list otherwise) to the audio binding's
`prepareQueue`. Keep generated module-to-hook injection; do not use `null` or
browser `SpeechSynthesis`. Games without narration state that explicitly and
wire no audio player.

For narrated steps, inspect Werewolf and Avalon before filling the skeleton.
`night=narrated` already wires `StepSlice`, formal `step.submit`, strict parsing,
`useStepInteraction`, seat selection and `StepCardPicker`. Replace the explicit
TODO definition; do not add independent completion flags or per-action dialogs.
Add approved scenarios in `nightScenarios.ts`, cover every declared step and
written sentence, and review the full candidate against its baseline through
[the catalogue workflow](../../../../docs/catalogues/README.md). Empty scenarios,
unfinished copy and missing baselines must fail, including on CI.
Use `useRoomAudioOrchestration` plus `useRoomAudioResume`/`RoomAudioResumeDialog`,
and shared `useRoomBgmControl` for saved volumes, host-only music, dawn stopping,
and cleanup on host loss or room exit. Games supply playback and acknowledgement
ports plus one BGM lifecycle mapping (`resolve<Game>BgmLifecycle`, exported from the
game's audio orchestration file) that is passed to both `useRoomBgmControl` and
`useRoomAudioOrchestration`; never phase predicates, replay overrides or
error-skipping policies. Narration recovery uses authoritative `state.isAudioPlaying`
in every phase; an 'auto' lifecycle additionally requires the host's "continue game"
gesture on entry. Automatic music starts only on a transition into 'auto'; a host
entering while it is already 'auto' starts it from that gesture.
Bind the existing "continue game" dialog to its reactive `isResumeRequired` signal.
After re-entry or a playback failure, the gesture retries the entire pending batch,
including opening, closing and dawn cues. Do not reconstruct audio keys from the
current phase: the engine queue already contains resolved role/count variants.
Preload, missing-asset, playback and cancellation failures must not acknowledge
the batch; log room, batch and cue context and offer recovery without requiring
a new room revision. Retry a failed acknowledgement without replaying completed audio.
Keep existing connection/reconnection handling unchanged; do not add a resume
dialog on same-page connection-status changes or while only a durable ack is pending.
A resume gesture only restores playback;
it is never a substitute for successful required narration or a manual stage advance.
For every step, specify the audible instruction, eligible actors, private view,
pending/confirmed/waiting guidance, and progression conditions together.
Progress counts player-action/confirmation steps, never individual audio clips.
Batch opening, closing and dawn cues around the actual actions, and test the exact
current/total. Closing narration may outlive the action phase: preserve the audio
lock and rejoin recovery until the full batch succeeds.
Test the real player-count/role variants, spectators, confirmed players,
confirmation before/after audio ack, rejoin, and playback failure.
Do not treat nonempty guidance or a bundled MP3 as evidence that the flow is correct.
When a step privately reveals other players, follow Werewolf's shared avatar
color highlights (`resolveHighlight`, `danger` for known evil peers), not extra
identity text badges. Build highlights from the effective viewer's private
projection, not the raw identity table; clear them when that viewer confirms or the step ends.
Test unauthorized viewers, spectators, count/role variations and bot takeover
switches, including returning to the original seat.

The identity-viewing client template keeps `RoomShell` in `kind: 'seats'`
throughout the game, matching Werewolf/Avalon. `RoomGameSummary` owns the
single configuration frame, game-name/count header and collapse control.
Public parameters go in its `settings` label/value pairs (the shared two-column
layout), not a subtitle. Keep introductions in the guide, omit redundant board
names, and put live status outside the disclosure. With no public content the
shared card omits its empty collapse control.
`BoardInfoContent` renders public role composition inside it without a second frame.
Replace the placeholder `create<Game>BoardInfoSections` with the approved
public role-count table; never derive public configuration from dealt
seat identities. Public role previews use `RoleIntroDialog` (the reveal card's intro entry), not the
view-record command. After dealing, default the board card to collapsed.
Keep identity/personal commands in bottom actions; use the shared
`RoomStatusSummary` in the `seats.bottomSummary` slot and `PanelDialog` for
on-demand public match details. `RoomShell` places that summary inside the
shared bottom action card, above progress, messages and personal actions.
The summary is shared with Werewolf's sheriff HUD, Avalon and Secret Hitler;
games own phase visibility and detail actions, not a separate summary layout.
Without identity viewing, the lobby still gets the same collapsible game
card with its public summary; play retains the existing workspace.
Declare the public room-image list in `assets/roleAvatars.ts` and preload it
through `useWarmImages` (`utils/useWarmImages.ts`) in `use<Game>RoomState`; include other room art.
Never derive public assets from a player's secret assignment. The role adapter
resolves the same portrait registry that the room preloads, and unknown
identities fail explicitly. A game draws only its own art: the placeholder
identity's portrait is the game's own `assets/avatars/web/<gameId>-<scaffold id>.webp`
(placeholder ids come from one source, `scripts/lib/new-game/scaffoldIds.mjs`;
static import; a missing file fails vite/vitest resolution) and its reveal
line art comes from the shared `getRevealLineart('<gameId>', id)`, which
throws `[FAIL-FAST] Missing reveal line art …` at module load; the dealt card's
1024px portrait (the same painting as the 512px one) is derived from the same
art table's ids through the shared `getRevealPortrait('<gameId>', id)`
(`packages/web/src/assets/reveal/portrait/<gameId>/<id>.webp`), which throws
`[FAIL-FAST] Missing reveal portrait …` at module load. The integration
report lists the files to supply; `contracts/revealArtOwnership.contract.test.ts`
forbids naming another game's line art or card portrait folder or importing a
portrait another game imports, and `revealArtCoverage.contract.test.ts`
(registered by the generator) checks every shown identity draws its own files.
Reveal animation candidates come from public board sections,
not privately dealt identities. Generated screen tests exercise all identity
phases and public previews; the engine protocol test includes an all-bot game
so reward eligibility cannot accidentally become an opening requirement.

## Shared room UI and acceptance

Before changing a room HUD or ended screen, inspect matching production screens
and shared room components. Reuse shared presentation; do not copy another
game's components or CSS. Every game uses the shared configuration card:
game/count in its header, public settings in its disclosure, live status
outside it, and no duplicate title or header action buttons. `玩法` is the
action zone's lookup-bar cell before dealing and the menu's manual row after.

Compare host actions phase by phase with Werewolf/Avalon: setup/share,
deal/view/begin, applicable bot viewing and confirmation actions, replay/music,
and restart (mid-game it aborts the round; at the end it is the host task, with
review in every viewer's lookup bar). A command is not proof of a host
control. Verify action visibility, dispatch, schema and engine authorization,
non-host/takeover rejection, pending/audio locks, and helper actions disappearing
when no longer applicable. Restart is a confirmed host-only reset that preserves
seats/configuration; a mid-game restart never settles rewards.

Verify the ended screen's ranking hierarchy, player/self labels, reward copy,
review/restart entry points and supported mobile layout alongside gameplay.
Record reused shared components and browser evidence in the integration report.

Identity games use the platform protocol in
`packages/game-engine/src/platform/room/identityViewing.ts`
(`haveAllViewed`, `buildIdentityViewingParticipants`,
`planMarkBotsViewed` / `decideMarkBotsViewed`). The checkpoint
requires every seat's viewing record, including seats filled by
automated players (`haveAllViewed` checks every participant;
participants carry `isBot`). Hosts may take over each bot seat to view
it individually; generated identity games also include the host-only
`<game>.bots.markAllBotsViewed` action and a test proving it marks every bot
and disappears when no bot remains unviewed. The engine protocol test covers
an all-bot game and confirms reward eligibility is separate from the viewing
gate. The room matrix tests host visibility, all-human-and-bot begin gating,
and the bulk-view remedy.
For identity-viewing games, the seat adapter may show an assigned bot's
localized role in `secondaryLabel` to the host only. Gate on both
`state.hostUserId === userId` and a bot occupant; return null for other
viewers, human seats, and identities not yet assigned. Keep a generated
adapter test for the host, another player, and a spectator.

Roster and takeover use the platform structures:
`packages/game-engine/src/platform/room/seating/` (roster decisions
and selectors) and the shared `useBotTakeover` assembly in
`packages/web/src/features/room/controllers/`. Read the platform files before
implementing and preserve each game's in-game click and lifecycle policies.

## Statistics and settlement

Every formal generated game ships a truthful completed-games baseline:

- Engine `publicStats.ts` owns its typed public DTO/parser and exact v2
  completion schema. `public.ts` is the only cross-package export.
- The terminal seam first evolves terminal events, then builds facts
  using `buildGameCompletionPayloadV2`. The minimum-human gate counts
  pre-filter humans in seat order; anonymous humans count toward the
  threshold, bots do not. Creative games must freeze their roster and
  apply author filtering after counting, mapping facts to the same
  filtered ordered recipients. Host-controlled bot actions belong to bots.
- Worker `effects.ts` accepts a union of two strict shapes: old completion
  payload (original rewards only), or complete v2 facts. Partial/malformed
  v2 cannot downgrade to legacy. Do not remove compatibility without
  reviewing in-flight and replayable effects and explicit approval.
- `<id>_user_stats` is a game-owned cumulative table declared once in
  `dbSchema.ts`, created by the registration migration, keyed by user,
  with account-delete cascade and a nonnegative integer count. It has no
  `game_type` constraint or per-game history ledger.
- `publicUserStats.ts` supplies `countGameStats` to `publishGameRewards`.
  The existing account helpers apply game counters and rewards in the
  same D1 batch/`stats_applied` boundary; only registered reward recipients
  accumulate and retries do not recount. Do not create a second deduper.
- Worker module hooks `parsePublicUserStats` / `getPublicUserStats` bind
  the existing authenticated `/api/games/:gameType/users/:userId/stats`
  route; no additional game HTTP route is required.
- Web query service uses `publicGameStatsOptions`, and `CLIENT_GAMES`
  binds `AccountStats` to the game-owned shared `GameStatsPanel`.
  Settings resolve that catalog contribution; the room hook calls
  `useGameProfileDetails` and its screen binds the same panel through
  `profileDetailsRenderer`. The
  callback supplies unknown on pending/error and the actual count on
  success, without changing existing item-unlock/equipment permissions. The account inbox
  invalidates this query key on rewards; do not add another cache channel.

The baseline counts one terminal completion, not wins/scores or a promise
of complete gameplay metrics. Before go-live approve and implement metric
sources/ownership, units (including round-settled labels), denominators,
time precision, history gaps/backfill, and payload/D1 migration policy
and immediate/delayed visibility. Default is immediate and no invented
historical facts; delay requires explicit visible-time/cache wiring.
Tests must cover terminal/repeated/restart/abort, threshold boundaries,
anonymous/bot/author ownership, strict legacy/v2, D1 atomic rollback/replay/
cascade/cost, HTTP and profile/settings loading/error/empty/count states.
For every approved non-baseline metric, add assertions to both engine
`__tests__/publicStats.test.ts` and Worker
`__tests__/publicUserStats.test.ts`; tests must pin its source, unit,
ownership, denominator and zero-denominator behavior. Generated completed-
games tests cover only the baseline and cannot stand in for those semantics.

## Word supply: three registrations, no fewer

When `wordLibrary` is turned on, a word-supply workflow must be
registered in all three places (report step 7; the three existing
workflows — fibking, undercover, drawguess — are the examples):

1. Registry entry `workerWorkflows` in
   `packages/game-engine/src/games/registry.ts`.
2. Workflow re-export in `packages/api-worker/src/index.ts`.
3. `[[workflows]]` binding in `packages/api-worker/wrangler.toml`.

The first is pinned by the wordLibrary weld in
`capabilities.contract.test.ts`; the registry's `workflowName` and
`binding` are welded to both the `[[workflows]]` deployment block and
`worker-configuration.d.ts` by `architecture.contract.test.ts`; the
re-export is checked there as well. The workflow body is hand-written at
`packages/api-worker/src/games/<game>/wordSupplyWorkflow.ts`. The
in-game preparation protocol
(`packages/game-engine/src/platform/room/preparation.ts`) and the
supply runtime (`packages/api-worker/src/platform/wordSupply/`) are
the existing mechanisms; read them before wiring either. The word-library
catalog is item 7 of `references/registration-checklist.md`; its
`word_games` / `word_categories` rows come with the supply migration in the
same change, not from the registration migration (item 11).

## Relay games

The shared relay machine lives in
`packages/game-engine/src/platform/room/relay/` (`assignment`,
`clock`, `evolve`, `gallery`, `tasks`, `types`) and is used by
pictionary and storyrelay. The generator does not pre-wire it; add the
game-specific binding when the design uses relay behavior.
A chain-style game wires it through a `domain/relay.ts` binding
module (pictionary, storyrelay).

## Review (本局复盘)

Every game declares its review once: `review` is a required field of
`defineClientGameModule` (`packages/web/src/games/model/defineClientGameModule.ts`),
and the bound room screen receives exactly that contribution. The
generator ships it wired into every skeleton (report step 3):

- `packages/web/src/games/<game>/review/to<Game>ReviewDocument.ts` — the pure
  `state → RoomReviewDocument` builder; the skeleton page is the
  ended hero plus the participant roster, built from the spectator
  view model, and a game that has not ended is a construction error.
- `packages/web/src/games/<game>/review/<game>Review.ts` — the contribution:
  `notEnded` before the end, then `available` to every viewer,
  shareable, with no confirmation.
- `review/__tests__/<game>Review.test.ts` — data assertions on the
  document and availability per phase and viewer, from a game played
  to the engine's terminal seam by the round builders in
  `packages/web/src/test-utils/<game>State.ts`.
- `packages/web/src/test-utils/<game>State.ts` also declares `<GAME>_REVIEW_ROUNDS`
  (lobby, ended, next round), which the generator registers in the
  cross-game contract `packages/web/src/__tests__/roomReview.contract.test.ts`.
- Room wiring: the room state hook calls `useRoomReview` and hands
  the overlay to the screen's `gameOverlays`; once the game has ended the
  adapter adds `buildRequiredReviewButton(entry, { gameType, phase })` to every
  viewer's actions (host included) — it stands in the lookup bar's review
  cell, and an ended room without an entry fails fast as a room invariant. The ended host task is `hostMovesTask([{ actionKey: 'restart',
standing: 'available' }])`; the review is never a host move.

The block vocabulary is closed (`packages/web/src/features/room/review/types.ts`;
the renderer, export and share flow live in
`packages/web/src/features/room/review/`). The platform owns the dialog title, the
share title and the generated-by footer (`reviewCopy.ts`); a game
declares only its kicker, file stem, footer choice and pages. A game maps its facts onto blocks and
semantic tones; content the vocabulary cannot express is a platform
vocabulary extension first, never game-side review JSX.

## Confirmations

Confirmations use `showAlert` / `showPrompt` from
`packages/web/src/utils/alert.ts`, a queue rendered by the single
`AlertHost` dialog (`packages/web/src/components/AlertHost.tsx`)
mounted in `packages/web/src/app/AppRoot.tsx`. Toasts use the sonner
`Toaster` mounted there.
