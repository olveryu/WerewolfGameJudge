# Cross-Game UI and Room Shell Contract

This is the current UI integration contract for new games and changes to existing games.
Use [DESIGN.md](DESIGN.md) for the visual baseline and
[multigame-platform-design.md](multigame-platform-design.md#25-新增游戏接入清单) for module registration.
Game-specific design documents describe gameplay, not a parallel design system.
For seat sizing, configuration placement and progress follow [room decisions](DESIGN.md#room-decisions).
Older card and slot descriptions below document wiring, not product approval.

## Ownership and Visual Baseline

Werewolf is the primary UI reference. Preserve its established configuration controls,
room hierarchy and interaction patterns; other games align with that reference. Do not
redesign Werewolf merely to make a new abstraction easier to introduce.

`statusScene` dresses the single resolved status, without replacing narration, deadlines or
the current prompt. Werewolf uses a night landscape with one moon per actual step and a dawn
landscape after the night. Only the public election panel supplies the sheriff emblem.

UI consistency includes configuration, every room phase, game-owned panels, dialogs,
drawers, loading, empty, error, selected, disabled and submitting states. Sharing a header
or importing the same component is not evidence that the complete UI is consistent.

Shared components own presentation and report intent. Game modules own values, validation,
permissions, visibility and commands. Do not add game-ID branches to shared components or
import another game's UI into a new game. When a control must look identical, its shared
component owns the complete geometry, including the value area, not just its outer wrapper.

## Configuration and Guide

| Surface                                         | Existing owner                                                                                                                                   | Caller responsibility                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page frame, bounded scroll and fixed actions    | [createGameConfigScreen.tsx](../packages/web/src/features/room/config/createGameConfigScreen.tsx) and `GameConfigPage.css`                       | `ScreenHeader`, scrolling form and separate submit footer; dialog mode uses `PanelDialog`                                                                  |
| Schema-driven config screen                     | [Config](../packages/web/src/features/room/config/) (`GameConfigScreenDefinition`, `GameConfigForm`, `useGameConfigScreenState`)                 | Engine `GameConfigSchema`, route parser, lobby `readConfig`, update command, failure copy; optional `summary`, `isFieldVisible`, `optionPictures`, `Extra` |
| Count / switch / radio controls                 | [Stepper](../packages/web/src/components/Stepper.tsx) and [GameSettings](../packages/web/src/components/GameSettings.tsx) with their sibling CSS | Values and intent callbacks; the form supplies them from the schema                                                                                        |
| Rules layout (quick start, full rules, notices) | [GameRules](../packages/web/src/components/GameRules.tsx) + each game's `rules.ts`                                                               | Accurate game-owned rules and tool limitations, as data                                                                                                    |
| Unified game configuration card                 | [RoomGameSummary](../packages/web/src/features/room/components/RoomGameSummary.tsx)                                                              | Game name/count, public content and phase collapse default                                                                                                 |
| Board status bar                                | [RoomBoardStatus](../packages/web/src/features/room/model/RoomBoardStatus.ts)                                                                    | Public context, one status line, progress, pending seats, notices, icon name, tracks and footnote as data; only the shell renders the bar                  |
| Room details panel                              | [PanelDialog](../packages/web/src/components/PanelDialog.tsx)                                                                                    | Title, scrollable details, close intent and fixed footer; a bottom sheet on a phone, a centred card from 600px                                             |

- Use the compact Werewolf settings hierarchy. Settings pages configure a game; long gameplay
  explanations belong in the guide. Preserve specialized editors such as Werewolf role selection.
- Session-based games do not write a config screen. They declare their lobby config once as an
  engine `GameConfigSchema` (`packages/game-engine/src/platform/config/configSchema.ts`:
  `count` / `toggle` / `choice` / `choiceSet` / `duration` / `fixed`, plus a cross-field `validate` hook) and
  register it through `defineClientGameModule({ config: (define) => define({...}) })`. The same
  schema backs `isValid<Game>Config`, the Worker zod boundary (`configSchemaToZod`) and the
  client form, so a limit is declared exactly once. See
  [game-config-schema-design.md](game-config-schema-design.md).
- The shared screen renders `${displayName}设置`, a reset action, one widget per schema field with
  its hint, inline validation under the offending field, and a footer summary plus
  创建房间 / 保存设置. Out-of-range counts disable the stepper at the bounds and report typed
  text inline; they do not alert. Fields marked `isRemembered` seed the next new room through
  `SettingsService.getRememberedGameConfig` and persist on change.
- When a short setup needs context, pass `flow` from the game's quick-start rules or an
  `Example` based on the public configuration. Keep longer `Extra` blocks below the form
  (e.g. the Avalon board preview). None may bypass schema validation.
- `Stepper` (`components/Stepper.tsx`) takes `label`, an `entry` (`{ kind: 'text', value,
onChangeText, readOnly }` for a typed count, `{ kind: 'readonly', value }` for a derived one), the three
  test ids and `decrementKey` / `incrementKey` (`KeySpec`, including bounds). `GameSettingsChoice` is the radio-pill group
  for choice and duration fields; options are announced by their bare label. `OptionTiles` is the
  check-box grid of a `choiceSet` field (one or several options, never none); a game supplies the
  tiles' pictures through `optionPictures`.
- A game whose host picks something for the round before it starts (猜猜我是谁's word packs) puts
  that pick in the lobby summary card: each change is the game's own config command, and the shared
  开始游戏 key starts the round with what the card shows.
- Werewolf keeps its role-selection `ConfigScreen` and `BoardPickerScreen`; its rules step renders
  `WEREWOLF_RULES_SCHEMA` through the same `GameConfigForm`.
- Preserve each game's input capabilities and validation. Do not silently change limits or
  add fallback values to make a common control fit.
- Provide a usable gameplay introduction: goals, basic flow, player/host responsibilities,
  and what the tool does and does not handle. Role/board catalogs are supplementary, not a
  replacement for the introduction.
- Keep editable rule settings separate from the read-only guide. Any current-room rules
  come from the matching authoritative room snapshot, not duplicated navigation state or
  hardcoded defaults. Preserve private-information visibility; show an explicit unavailable
  state when the requested room configuration cannot be read.
- `PanelDialog` is a dismissible detail surface (a bottom sheet on a phone, a centred card from
  600px, `docs/DESIGN.md#浮层`), not a universal confirmation dialog. Use the existing confirmation/sheet primitives when dismissal, pending-state
  locking or responsive presentation differs; preserve those behaviors while aligning visuals.

## Configuration Submission

`useGameConfigScreenState` submits through
`src/features/room/controllers/useRoomConfigSubmission.ts` for every schema-driven game.
It composes the creation and command controllers, exposes their combined pending state,
returns to the active room only after an accepted edit, and replaces the config route after
successful creation. Creation failures keep the game-specific `creationLabel` and the shared
error pipeline; Werewolf's rules step keeps its own `useGameRulesSubmission`.

Games retain the authoritative lobby read (`readConfig` returns null outside the lobby and the
screen fails fast), typed update commands, creation payloads and command-failure copy. The
shared layer does not synthesize configs or change host-command dispatch options.

## Room Controller Composition

All eight room hooks and the new-game hook template use
`src/features/room/controllers/useRoomPresentationController.ts` for the share controller,
once-per-created-entry QR presentation, title gestures and gacha status. Games supply their
display name, room code, authoritative host flag and entry reason. This composition does not
interpret game phases; Werewolf supplies its entry reason through the Screen-to-hook contract.

`src/features/room/controllers/useRoomRosterController.ts` binds standard seat commands,
seat confirmations, profiles and host clear/fill confirmations to one authenticated session.
It exposes the controllers and their capability actions without deciding lifecycle permissions.
Pictionary, FibKing and Undercover pass those actions into their existing game-owned capability
factories, preserving their different in-game profile and seat-tap behavior.

Avalon, DrawGuess and Story Relay share their standard setup composition:

- `src/features/room/controllers/useRoomSetupController.ts` composes the roster controller with
  standard setup capabilities and setup-only profile viewing. Games supply
  lifecycle facts, occupancy, bot support and configuration/share callbacks; they do not repeat
  the controller-to-capability wiring.
- `src/features/room/controllers/createRoomSeatPressHandler.ts` executes setup seat intents and
  delegates unconsumed in-game taps to the shared adjudicator. Games keep their profile-target
  resolvers. Avalon consumes game-specific seat picks before calling this handler.
- Games supply bot-seat predicates and viewer projections; the shared menu owns takeover. Role viewing, deadlines and gameplay commands remain game-owned.
  Sharing roster controllers does not require replacing game-owned capability factories or click policies.
- Stage deadlines: the server-side scheduled settle effect is the only expiry path; no client sends any expiry command — the countdown is display-only.

The new-game room hook template emits both shared bindings so new games do not regenerate
copies of the execution branches or controller wiring.

## Narration and Resume

Narrated games bind playback and durable acknowledgement ports through
`src/features/room/audio/useRoomAudioOrchestration.ts`, plus one BGM lifecycle mapping
that is also passed to `useRoomBgmControl`; games do not supply phase predicates,
replacement replay queues or failure-skipping policies.
The authoritative `isAudioPlaying` slice governs narration recovery in every phase,
including daytime and closing narration after an action phase ends. A host entering
while the BGM lifecycle is `auto` also gives the "continue game" gesture once.

Bind `useRoomAudioResume` and the existing `RoomAudioResumeDialog` to the shared
reactive `isResumeRequired` signal. Re-entry and playback failure require a gesture
to replay the complete pending batch, preserving engine-resolved cue keys and order.
Preload, missing-asset, playback and cancellation failures leave the batch
unacknowledged. Report the room, batch and playback stage, never cue keys or URLs.
The shared foreground player bounds loading to 15 seconds and checks the media clock
once a second. Ten seconds without foreground progress during start or playback
rejects the clip, never acknowledges it. A visibility pause suspends these checks;
returning starts a new check interval. There is no overall narration length limit.
The host retries playback with “重新播放” or a completed batch's confirmation
with “重新确认”; rejoining still uses “继续游戏”. Pass `showConfirmation` from
the orchestration through `useRoomAudioResume` to the mounted `RoomAudioResumeDialog`.
Only a matching host dialog for the completed batch replaces the confirmation
error toast. Keep the error pipeline active, including when the dialog is absent.
Only completed narration may be acknowledged; an acknowledgement retry does not
replay completed clips. Same-page connection-status changes do not create a new
resume prompt, including while a durable acknowledgement is pending.
Keep connection/reconnection handling in `RoomLink`, not the audio lifecycle.

## Shell Model Assembly

All seven game adapters use `src/features/room/model/createRoomShellModel.ts` to assemble
the public shell fields and seat board. Game adapter inputs inherit the shared contract,
omitting fields that the game computes rather than duplicating common field declarations.
The factory copies only declared output fields; spreading a game adapter input into it does
not expose game state, controllers or private projection inputs on the returned model.

- `RoomShellModelInput` accepts standard header callbacks and gacha status; the factory delegates
  header construction to `buildRoomHeaderModel`.
- `RoomShellModelWithHeaderInput` accepts a complete header. Werewolf retains its precomputed
  ticket count and avatar callback instead of reconstructing gacha state.
- Games supply authoritative `phase` and nullable `step`, the `viewer`, seat-source projections,
  profile and confirmation models, player actions, a lazy `buildHostManagement`, and
  bot-control projections. The factory does not infer phases, lock seats or decide
  permissions; it does enforce action ownership (see "Action Ownership" below).
- The new-game adapter template uses the same factory and input contract as shipped games.

### Narration Status

`RoomShellModel.isAudioPlaying` is a required presentation input. Games with narration project
the authoritative room snapshot's playback flag; games without narration explicitly supply
`false`. Never derive this shared status from the host device's local audio player or introduce
another stored playback flag.

`RoomShell` passes the flag to `RoomActionStatus`, placing its narration text with the room
status for hosts, players and spectators. Narration remains visible without buttons, preserves
progress, and does not replace game-owned guidance or step navigation. The text disappears
when the authoritative flag clears. Games must not place the same narration text in their own
message or an inert button.

The flag does not disable actions in the renderer. Games retain their existing interaction
policies: Werewolf hides its night action guidance and actions during playback; Avalon allows
night information confirmation alongside narration. Host-management audio locks remain separate.

The adapter generator binds `state.isAudioPlaying` when `audioOrchestration` is enabled and
emits `false` otherwise. Generator acceptance executes the audio-enabled output's
queue-to-shell-to-panel and acknowledgement transition.

### Narration Preparation

Werewolf and Avalon prepare narration through the shared audio player port's `prepareQueue`,
before queued playback and before replaying a step after host rejoin. Werewolf selects clips
from the latest authoritative snapshot's public board; Avalon uses its fixed first-night list.
Host start commands do not preload audio. Preparation starts buffering; it does not wait for
every clip to finish downloading. Missing-asset errors remain fail-fast, and playback failures
continue through the shared audio error pipeline.

### Avalon Host Controls and Music

Avalon uses the shared host-management surface for role assignment, bot identity viewing,
start and restart; during an unfinished game restart aborts the game. It also exposes bot
confirmation when the current night step has unconfirmed bot participants.
Host commands remain subject to submission and narration locks. Setup controls do not become
available during play, and vote/quest settlement remains automatic.

`avalon.game.restart` carries the game sequence and ended status and returns the game to
lobby, preserving seats, configuration and game sequence. Restarting an unfinished game
does not emit a winner or reward settlement. `avalon.bots.markAllBotsGroupConfirmed`
confirms only bots participating in the current night step. Human confirmations and narration
acknowledgement are still required before advancing.

Only the host runs BGM, using the existing music catalog, saved settings and audio service.
Music settings are available in lobby, identity viewing and after the game. The room's
play/pause tool stays separate from narration state. Automatic playback covers the night
only: it starts when the night opens and the shared audio core (`RoomAudioOrchestrator`)
stops it right before the dawn narration (`NIGHT_END_AUDIO_KEY`), so music never overlaps
the dawn voice. Day phases never auto-play; a host's manual play/pause survives day phase
changes. Restart, game end, loss of host ownership and leaving the room stop BGM.
Automatic playback starts only when the night opens. A host re-entering during the night,
including after a page reload, first presses "continue game", which resumes narration and
music from that gesture. Re-entry does not claim playback has resumed.

## Room Content

### Identity-game layout

The new-game `identityViewing` template follows Werewolf/Avalon rather than
replacing the board with a workspace: `RoomShell` uses `kind: 'seats'` in
lobby, identity viewing, play and ended. Public configuration goes through
`RoomGameSummary`, collapsed by default after dealing, with shared `BoardInfoContent`.
Public role composition comes from configured counts, never dealt seat
identities; role previews do not mark any participant's identity as viewed.
The viewing-phase identity action is primary and tracks the effective seat's
view status; in play and at the end it is secondary. Spectators have no
identity action, and a pending command disables it. The host task is pending
in the lobby and, after the host has viewed their own identity (or has no
seat), during viewing. Non-identity templates retain their workspace.
Generated games expose only the host's sequence- and phase-checked `game.restart`
command for returning to preparation; stale `game.abort` and `game.returnToLobby`
commands are rejected at the public boundary.

Every game, including non-identity games, uses the same `RoomGameSummary`
card wherever its room information is shown. In Werewolf, Avalon, Secret Hitler,
FibKing and Undercover the `lineup` bookmark reads `板子`; the game name and
count label its accessible group. `RoomBanner` carries the public prompt in ordinary
rooms, including workspace endings and relay playback. Keep the 70px bookmark
8px from the right, expanded by default only in the lobby. Tracks, results,
timers and controls remain outside the fold. Dedicated stage HUDs have no bookmark.
Identity lineups use pine ink and
other configurations use paper with a `配置` bookmark; only the palette changes.
Both share the Song tally and title, wordless game panorama, brush edge and
bookmark placement. The lobby shows
one `已入座 7 / 12 人` count (without a denominator for a free roster) above the
seat/start prompt, never a redundant `待开局` or `座位已满`. When the table
is full and the host's awaited deal action is ready, the count alone leads
the board and the primary key names the action. Other players still see whom
they are waiting for. This does not apply to a ready start key. Keep the actual
blocked reason accessible on the action. The full table's host sees their own pending
deal or start, or the actual blocking reason. With neither a reason nor an awaited
move, show only the count. A `RoomLineup` supplies public sections
and a preview callback, not a layout flag. When the role itself defines the
group (FibKing and Undercover), `kind: 'role'` keeps its own row, tone and
preview button with count and chevron, without a duplicate label. A faction
still has its label even if it contains only one role. Faction labels are non-interactive
Song text with an upright, broken-ink frame in the faction color. The frame
uses the existing gutter, not role space or extra row height. The board keeps
clickable role names and counts, then public settings, without large portraits
or a second illustration. It defaults to collapsed only once dealt.
The dealt header reads the same `ViewingProgress` as the host start gate, never
private cards or the currently controlled seat. A judge's instruction replaces
the tally. For a seated participant viewing their own card, keep the actual phase
and exactly one line: `已查看 X / N 人` before personal confirmation, `还差 X 人查看`
after confirmation while others remain, then `全员已查看` for the playing host or
`等待房主开始` for other players. The remaining count is total minus viewed.
Opening or reviewing a card does not replace confirmation. Games retain explicit
guidance for takeover, judges and unseated viewers. Opening the public lineup does
not acknowledge a card. Toolbox with identity enabled uses the same header over
its member list, not numbered seats or a fictional viewing checkpoint. Its hands
can contain several cards. Disabling identity cards switches the same roster to
the plain configuration. Forehead's theme packs are ordinary public settings,
not a lineup; it never exposes a self-view.

Toolbox uses the same actual host start action to determine readiness when
identities are enabled, and shows `工具可用` for independent tools.
Keep the header within the parent grid's content width. The panorama from
`gameGuideCover` fades on all four edges between text and bookmark. It adds no
accessible label. Longer instructions can take more width and grow the
header beyond its usual 86px rather than being clipped or shrinking the type.
When an action and its quoted label do not fit together, wrap between them
before breaking either phrase.
`玩法` is a cell of the action zone's lookup bar before dealing and
an entry of the menu's manual section afterwards (see
`docs/room-action-zone-design.md`). There is no separate title above a
second configuration card.
The shared component owns the entire frame, responsive header, controls
and collapse state; callers provide public configuration copy and content.
Public parameters use its typed `settings` label/value pairs, rendered as a
read-only two-column description list below the role composition when present.
The lobby and configuration dialog use the same `RoomGameSettings` sheet:
one paper wash with gold rules, vermilion endpoints and decorative ink icons.
Supply an explicit icon, `toggleSetting` for text-bearing on/off seals or
`countSetting` for Song-style numerals with quieter units. Never infer presentation
from game IDs or translated strings. The full value stays available to guides.
An unpaired item spans both columns; narrow sheets stack, and long values wrap.
Fit each visual row independently. Keep icons, labels and values inline only
if every item in that row fits its column at the normal inline icon size, with
`--space-small` between elements and on each side of the divider. Otherwise put
both values below their labels. An unpaired last item or a row in a narrow
single-column sheet decides on its own width. Recheck after resizing,
font changes and content updates. A single setting retains its natural wrapping.
Werewolf passes the same public settings to the lineup and `本局配置`: only
`首日警长竞选` and `女巫可自救`, read from the current room rather than creation
preferences. Never include `黑死病模式` in these rows, even for the host.
Its private explanation stays in the host's `玩法` → `本局` entry.
Do not combine settings, introductions,
board names and live status into a subtitle. Werewolf starts directly with its
role composition, without the preset name. Game introductions stay in the guide.
The old transparent collapse control is superseded by the
[lobby bookmark](DESIGN.md#room-decisions). Preserve native keyboard behavior
and expose the expanded state.
A narrow window wraps the header; do not shrink approved typography, hide icons,
or remove punctuation to fit it (packages/web/AGENTS.md「Choose the viewport」).
`BoardInfoContent` renders public role counts without another frame.
Games without roles put their existing public parameters inside the same
card. Keep existing phase visibility and stage/canvas layouts. The card
takes no status input: each game renders its live preparation/error status
outside the card, so folding cannot hide it.
A card without settings or role content keeps its title but has no empty
disclosure control.

The guide body opens in `PanelDialog` without page navigation.
During and after play, open the public board from the menu's `本局配置`, reusing
`BoardInfoContent` and `RoomGameSettings`. The guide stays expandable; the public
reference fits its contents and scrolls at the sheet limit. Use `GameFlowStrip` via
`RoomGameSettings.flow` when the parameters refer to stages. Keep live status outside that dialog.

Seat content has exactly one status bar above the seats. Games describe their
stage status as `boardStatus` data (`RoomBoardStatusModel`) — Werewolf's sheriff
election, Avalon's mission state and tracks, Secret Hitler's government vote and
policy tracks, and Undercover's winner — and decide when it appears; the shell
renders it. Detail surfaces remain game-owned: Werewolf uses its election details
sheet and vote dialog; Avalon and Secret Hitler use `PanelDialog`. Secret Hitler
hides its status until first-night narration finishes and the authoritative
phase enters the election. Do not put an expanded stage
card, terminal player list or full match history above the seats. Personal
instructions, identity viewing and commands stay in the bottom model;
private results stay behind explicitly authorized actions and overlays.

### Room Action Hierarchy

Every action uses the shared `RoomAction` shape: a stable key, label, semantic category, explicit
state (`ready`, `busy` or `blocked`), optional icon/test ID, and an optional declared
`confirmation` (title, body, tone, confirm label). Player actions add an audience and pending
marker. A player model has one ordered `actions` list, a nullable `group` for the actions of a
multi-action step, status text and progress; non-group games set `group: null`.

Two pure projections place those actions ([room-action-zone-design.md](room-action-zone-design.md)):

- `buildRoomActionZone` projects what the viewer has to do now into the **action zone** at the
  bottom edge: pending player actions and the current step's actions (a group is laid out flat,
  with no sub-level) and the host task's moves form the upper tier; below it the **lookup bar**
  holds what the viewer looks up — every action declaring a `slot` (identity → record → review →
  guide → strategy: a viewed identity card, 警长详情 / 对局记录 once the round has
  a settled record, 本局复盘, 玩法 / 攻略 before dealing), one
  row of equal cells, at most five. The zone is absent when there is nothing to do and nothing
  to look up; narration hides it whole, lookup bar included. Every row (a section's keys, the
  confirm row, the lookup bar) is arranged by one function, `arrangeZoneRows`; a blocked key
  shows a lock and keeps its reason as its accessible description, and pressing it answers with
  a notice toast. In single-column seat rooms only, reserve the tallest complete seat
  row and give the zone its natural height within that budget. Independent actions
  scroll with their sections. For the shared answer/lookup row and the single-scroll
  fallback see [Room arrangement](DESIGN.md#room-arrangement).
- `buildRoomMenu` projects everything else into the **menu** opened from the header's 「菜单」
  key: other queries about the round (本局), the manual, room tools, host tools and danger actions.
  Safe entries are icon tiles and destructive entries full-width danger-outline keys. An entry
  closes the menu before it acts; a blocked entry prints its reason under it.

An action stands in exactly one of the two. A game never asks for a confirmation itself: it
declares `confirmation` on the action, the zone asks it in place (the confirm key ignores
presses for a moment after it appears) and the menu asks it in a dialog; the
`ROOM_ACTION_MODELS` block in `eslint.config.mjs` bars action-model files from importing
`confirmAction`. Seat picking is done on the seats: a step's only seat action is live at once
and the zone's hint names it, several seat actions are armed by their keys, and the question
that follows is asked in the zone. Step questions and private notices are zone interactions
(`RoomZoneInteraction`: `confirm`, `notice`, `selecting`) that the game passes to `RoomShell`
as `zoneInteraction`, with `seatHint` and the required `stepHeading` (the step's title and
portrait as one value, or an explicit `null`).

`RoomActionStatus` is separate from the action zone. Seat content places status above the seat
board as exactly one `RoomCompactStatus` (context, one status line carrying `actionMessage`,
optional progress, pending seats, public notice lines, then score tracks and a footnote below a
divider). The model holds data only: the icon is an `IoniconName`, tracks are `RoomTrack` cells
(state, title, lines and an optional read-only rule detail), dots or a non-interactive lineup
(leader's public portrait, required positions and public selections only) rendered by the shared `RoomTracks`.
Avalon shows the confirmed preselection during nomination and replaces it with the actual
proposal during voting. The task paper annotates the illustrated mission track with the latest
public result. Lady checks, assassination and the local early-strike decision (including confirmation)
keep the mission track without a proposal counter. Only the acting player sees their unconfirmed
target. At game end the cover states the verdict and reason, without a next proposal.
Secret Hitler shows one chancellor slot during
election after narration and the nominated government during voting. Neither local drafts
nor votes enter this diagram, and it is absent from history and policy previews.
No field takes React content. `resolveRoomBoardStatus` merges the inputs as a pure function.
The game's `boardStatus` supplies its data, falling back to the shell's `statusIcon` and phase label;
without one the shell shows the phase or lobby status. `statusNotices` are public text lines (e.g.
dawn announcements) the shell keeps inside that same bar in every phase, with or without a
`boardStatus`. Audio narration and seat selection replace only the message line and hide progress
and pending seats, keeping the context, notices, tracks and footnote. Games never render the bar or its
lines themselves: only `RoomActionStatus` imports `RoomCompactStatus` and no other source uses a
`room-compact-status*` class, pinned by
`packages/web/src/__tests__/roomBoardStatusOwnership.contract.test.ts`, and the shell's one-bar
rendering is pinned in `RoomShell.stage.test.tsx`; the web test setup fails any test whose room
renders more than one bar. Stage content
keeps its status in the HUD and has no action zone. Dialog and game-workspace
controls remain game-owned and are not moved into the zone.

### Action Ownership

Who sees which action and how the host learns what to do next is a declared,
machine-checked contract.

**Viewer identity.** `RoomShellModel.viewer` (`src/features/room/model/RoomViewer.ts`) declares
`userId`, `isHost` and the viewer's real seat, or explicitly marks a participant without a
numbered seat using `participation: 'seatless'` and `seat: null`. Bot takeover widens the
effective seat through `resolveEffectiveSeat(viewer, controlledSeat)`; it does not change viewer
identity. `resolveRoomViewerAudience` is the seat-based audience projection used by existing
adapters and tests.

| Model            | Holds                                                                                         | Audience                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `playerActions`  | The viewer's own participant/spectator actions and an optional group for a multi-action step. | `participant` requires an effective seat or explicit seatless participation; `anyone` is available to spectators. |
| `hostManagement` | The host task and complete flat inventory of host actions.                                    | Built lazily only for `viewer.isHost`; otherwise `null`.                                                          |

`createRoomShellModel` validates audiences for direct and grouped player actions and rejects
actions duplicated by the host task. The renderer does not inspect roles. Commands owned by a
game workspace remain in that workspace; host flow commands remain in `hostManagement`.
Profile targets can identify a human without a numbered seat; such targets cannot expose the
shared kick-seat or leave-seat actions. A game's account-based participation actions remain
separate from those numbered-seat commands.

`room.seat.kick` is a lobby command. A game whose host may also remove a seated player outside
the lobby passes a `RoomSeatRemoval` to its room controller: for one profile target it returns the
consequence to print, the subject of the question and the game's own command. The profile card
then offers the removal wherever the game returns one. 猜猜我是谁 offers this only during a round.
A stage opens the card from the roster sheet through the content's `onOpenRosterProfile`; omitted,
roster rows have no profile key.

#### Host Task

The host task is the declared "what to do now" entry in
`RoomHostManagementModel.task`. `RoomHostManagementModel.actions` is the flat host-action
inventory; every task reference resolves to one of these actions, so the task has no handler.

```ts
interface RoomHostManagementModel {
  readonly task: RoomHostTask | null;
  readonly pendingActionKeys?: readonly string[];
  readonly hasPendingDecision?: boolean;
  readonly actions: readonly RoomHostAction[];
}

interface RoomHostMove {
  readonly actionKey: string;
  /** The move's weight, read through the same table as a player action's standing. */
  readonly standing: RoomPlayerStanding;
}

type RoomHostTask =
  | {
      readonly kind: 'moves';
      /** This step's moves in declaration order; at most one awaited. */
      readonly moves: readonly [RoomHostMove, ...RoomHostMove[]];
      readonly note?: string;
    }
  | {
      readonly kind: 'message';
      readonly text: string;
      readonly escapeActionKey?: string;
      readonly note?: string;
    };
```

An action's `state` carries its availability and blocked reason; a message may reference one
escape action; a moves task lists this step's moves, each with its own standing
(`hostActionTask(key)` is one awaited move, `hostMovesTask(moves)` the general form).
`resolveHostTaskView` validates these references, a repeated move, more than one awaited move,
and unique pending keys, and throws `InvariantError` with the game, phase, step,
rule and keys. The host section of the action zone shows the task's message and note
above its keys. Pending actions are ordered first as secondary keys; each move is drawn by its
standing through `ROLE_OF_STANDING` (awaited filled, emphasized tonal, the rest secondary), and a
destructive action (which must carry its confirmation) as a danger entry. A host action that
declares a lookup `slot` and is not a move of this step (Werewolf's 昨夜信息 once read) stands in
the lookup bar's record cell. When the viewer's own actions hold an awaited key, the
host's filled key steps down to secondary, so the zone has one filled key. Host commands
stay in `hostManagement`, never in the player's actions: the task's actions stand in the zone
and the rest of the inventory in the menu's room, host and danger sections. A host group
(for example last-night information with its announcements) is laid out as its child actions;
neither the zone nor the menu has a sub-level.

Zone keys and menu entries use the action's declared test ID. The zone carries
`data-zone-state` (`choices`, `confirm`, `notice`, `selecting`) for tests.

`stage` content has no action zone. The host task is null and every host action declares
`stageMenuRole`: `abort` ends the round (`buildResetToLobbyAction`), `skipTurn` ends one player's
turn (`buildSkipTurnAction`). The stage HUD renders status, and the header menu holds the
directory and the authorized host actions.

A question can outlive what it is about: the turn it would skip ends, or the player it would
remove leaves. Such a `confirmation` names its `subject` (for example the game and turn number),
and the menu takes the dialog back as soon as the action is gone or names another subject. The
command still carries its own scope; the engine, not the dialog, decides a late one.

#### Review （本局复盘）

Every game has one review, declared as `review` in its client module
(`RoomReviewContribution<TState>`, `src/features/room/review/types.ts`) and rendered only by the
platform: the game turns state into a declarative `RoomReviewDocument` (closed block
vocabulary; the game writes every fact, the platform owns the review title, share title and
generated-by footer in `reviewCopy.ts`); `useRoomReview` resolves it for the viewer and
returns the entry, `open`, `shareAll` and the overlay (dialog, hidden export stage, share
progress). Surfaces render the entry only through `buildRequiredReviewButton` (in every phase that shows the review — every
game's ended phase, werewolf's day — a missing entry fails fast as a room invariant) over `buildReviewBottomButton` (audience `anyone`, every
viewer including the host, the lookup bar's review cell); a game never writes review JSX, a share
pipeline, or its own export dialog. Availability is the game's: `notEnded` renders no entry,
`notPermitted` renders it disabled with the reason, `available` carries the document, whether
the viewer may export it, and an optional confirmation before opening. The dialog prints the
page edge to edge with a share footer (`保存／分享图片`; multi-page documents add a pager,
`保存／分享全部 N 页` and `仅分享本页`) and captures pages in the background while open, so a
tap reaches the system share sheet at once. Pinned by `src/__tests__/roomReview.contract.test.ts`
(every game, every document) and the platform tests under `src/features/room/review/__tests__/`.

`RoomShell` owns the shared header, connection/status ribbon, seat control banner, status,
action zone, menu, profile and invitation surface. Game screens provide models and
content, not another copy of those surfaces.

`content` is an explicit discriminated union:

- `seats`: `contextHeader` and `beforeSeatBoard` form the shared seat-board view, and nothing renders below the seat board; optional `boardStatus` is the game's data for the one status bar, which only the shell renders. Optional visual content is explicitly `null`.
- `workspace`: `element` supplies one game-owned workspace. Seat-board slots are not accepted and are not silently ignored.
- `stage`: an in-play stage ([room-stage-layout-design.md](room-stage-layout-design.md)). `hud` (`RoomStageHudModel`) declares the information bar — game chips, the roster chip, the countdown and optional secondary chips — and `element` fills the remaining height, usually a `RoomTaskFrame` whose footer is the game's own dock. Optional `hudAction` is game-owned; its `placement` puts it in the secondary information row (`details`) or on the first row before the countdown (`primary`, only for a phase without a secondary row, which the HUD enforces). The shared shell does not interpret its behavior.

Stage content keeps its game-owned workspace and HUD while using the shared menu surface:

- **Menu in the header.** Every viewer opens the shared menu from `roomMenuButton`, the same key and sheet as in seat rooms; there is no action zone. A stage model must have empty player actions, `hostManagement.task === null` and no narration; `assertRoomStageShellModel` throws otherwise. The menu uses the current authorized stage actions (for example `restart`) and their declared confirmations; dialogs open after the menu closes. Leaving the stage brings the action zone back when there is something to do.
- **Skeleton.** Identity games retain the seat board after dealing. Non-identity games generate a `workspace` for play, not a `stage`. Wire the approved layout, phase actions and public configuration explicitly. The guide page and room dialog share one guide body.
- **Takeover in the room menu.** The [shared policy](room-stage-layout-design.md) covers the 12 bot-enabled games, not seatless `toolbox`. Only the host can select, switch directly or release via 「机器人接管」. [buildRoomBotMenu](../packages/web/src/features/room/model/RoomBotMenu.ts) excludes the current seat and offers actual bots on seat boards or `acting` / `pending` bots from the stage roster. A workspace or rosterless stage offers release only. With neither a target nor active control, hide the entry. The roster shows progress and optional profiles; neither it, profile cards nor seat long-press offer takeover.
- **Roster from the seat source.** `groupRoomStageRoster` groups occupied seats from `RoomSeatDataSource`: the declared acting seat, success-toned status badges as done, everything else pending. Games compute the chip summary from the same grouping and never pass a second seat list.

Werewolf, FibKing and Undercover use `seats`. Pictionary, Story Relay and DrawGuess use `seats` in their lobbies, `stage` in active phases (DrawGuess word select, drawing and round end; Pictionary and Story Relay answering, transition and settling), and `workspace` for gallery and ended screens. Header actions, host management and game overlays remain independent of this choice. Host actions live in the action zone and the menu at every width; there is no host sheet or wide-screen inspector.

This contract changes no game rules, session lifetime, viewport breakpoints, seat layout, or overlay behavior. It removes the implicit `gameWorkspace === null` mode switch and the redundant lobby props previously passed during Pictionary gameplay.

`RoomShell` types content as a discriminated union. [RoomShell.stage.test.tsx](../packages/web/src/features/room/components/__tests__/RoomShell.stage.test.tsx) covers the header menu, absent stage action zone, direct switching, release with and without a roster, and fail-fast guard. Browser room tests cover the rendered game flows.

Game-owned workspaces are not exempt from the visual contract: toolbars, status, timers,
selection, waiting, retry and results use the shared hierarchy and theme. Preserve domain
behavior such as canvas gestures and automatic submission. Relay inputs live only in the current page and turn; refreshing or leaving discards unsubmitted input. `RoomTaskViewport` keeps task content and completion actions above native and web keyboards. Pictionary's guide action is lobby-only;
do not insert it into the drawing/task workspace. Define guide visibility explicitly for new games.

Mid-game relay host commands such as restart belong in the shared room menu (at the end, restart is the host task in the action zone), not a second footer in the task workspace. Writing and drawing enter collection automatically when all seats are ready or the deadline expires; there is no host command to force collection. Story Relay keeps the writing workspace fixed; previous text and the editor scroll internally. Completed stories remain scrollable for reading.

## New-Game Acceptance Checklist

Before implementation, record the target game's applicable surfaces and their existing shared
owners. Before declaring completion, record evidence for each applicable row below. Mark an
inapplicable surface explicitly with its reason rather than silently omitting it.

| Area             | Required review                                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------- |
| Config           | Create/edit modes; full controls, limits, editable values, selections, fixed submit and pending state          |
| Lobby            | Summary/guide, long names, empty/occupied seats, own seat, spectators, host and bot controls                   |
| Active phases    | Each materially different phase; personal vs host actions; private vs public information                       |
| Overlays         | Open/close/cancel/confirm, dismissal while submitting, scrollable long content, fixed actions                  |
| Recovery/results | Loading, empty, failure/retry, connection recovery and final results where supported                           |
| Review           | Document per reviewable phase; entry per audience; paging; export, drawing failure and retry                   |
| Layout           | Representative narrow mobile and desktop; keyboard, long text, text scaling, no overlap or horizontal overflow |

Verification has distinct layers:

1. After implementation run focused behavior/type/lint checks. Reuse existing tests and helpers.
2. Test shared-control geometry and callbacks for the supported `Stepper` entries (typed and display-only).
   Check form logic in [gameConfigFormModel.test.ts](../packages/web/src/features/room/config/__tests__/gameConfigFormModel.test.ts) and shell variants
   against `ComponentProps<typeof RoomShell>` and the real shell tests above.
3. Add the new game's applicable create/join/config/guide/core-flow coverage to existing E2E
   conventions. Assert visible behavior, not only the presence of a shared component import.
4. Consolidate necessary browser acceptance into one representative mobile/desktop pass;
   do not repeat screenshots after each edit. Verify actual dimensions, content and interaction,
   including input vs text rendering where relevant. Unrun visual checks remain unverified.
5. Run [scoped checks](../AGENTS.md#verify-and-report) locally. PR CI requires functional and
   visual coverage through `ci-gate`. `pnpm run validate:agents` checks instruction files, not UI equivalence.

When changing a shared contract, inspect all consumers and update the owner, relevant tests
and this document together. A new game must not copy a control merely to bypass a missing
capability; identify the missing capability and agree its ownership first.
