# Session, link, and audio-lock pointers

This reference holds the detail behind the three one-line pointers in Step 2 of `SKILL.md`. It states only what was verified against deciding code at drafting time. For any behaviour beyond this page, read the cited file; do not extend these summaries from memory.

## State identity

Each game owns a strict parser in `state/parseState.ts` and a codec in `state/codec.ts`. The codec validates the current state shape and game identity at the protocol and persistence boundaries. There is no per-game state version or persisted-state migration; invalid stored state fails fast when the worker reads it.

Deciding files: `packages/game-engine/src/games/<game>/state/parseState.ts`, `packages/game-engine/src/games/<game>/state/codec.ts`, `packages/game-engine/src/platform/protocol/roomSnapshot.ts`, and `packages/api-worker/src/platform/commands/RoomStateStore.ts`.

## Realtime link (RoomLink)

The link implementation lives in `packages/web/src/platform/realtime/`, not under `packages/web/src/features/room/`. Its parts:

- `RoomLink.ts` — the link implementation class and the room lease.
- `linkReducer.ts` — the pure connection state machine (six statuses: idle, connecting, syncing, live, waiting, closed), full-jitter exponential backoff capped at 10,000 ms, unbounded reconnection, terminal close codes only stop it.
- `LinkRuntime.ts` — the imperative shell that executes the reducer's effects.
- `RoomLinkFactory.ts` — the factory; one production instantiation site.
- `types.ts` — the link interface (`getSnapshot`, `subscribe`, `connect`, `dispatch`, `retryNow`, `close`), snapshot phases (idle, entering, ready, closed), and dispatch outcomes (committed, rejected, unavailable, undelivered, cancelled).
- `commandTransport.ts` — one HTTP command send per dispatch; no retry at this layer.
- `CommandOutbox.ts` and `outboxStorage.ts` — delivery and replay policy, including durable commands that persist locally and replay until the server decides.
- `SocketChannel.ts` — the socket adapter.

The wire protocol is version 2, defined in `packages/game-engine/src/platform/realtime/protocol.ts`. Client-to-server frames carry only a sync request with a known revision; server-to-client frames carry sync results, state updates, and inbox hints. Snapshot payloads decode through the game's state codec. Close codes are defined in `packages/game-engine/src/platform/realtime/closeCodes.ts`; only terminal codes stop reconnection.

Entry into a room goes through `packages/web/src/features/room/components/RoomEntryBoundary.tsx`, which requires an authenticated user, runs `packages/web/src/features/room/controllers/useRoomEntryController.ts`, and renders children only when the controller is ready. Game room code starts from `packages/web/src/features/room/controllers/useReadyRoomSession.ts`, which fails fast on a non-ready snapshot and exposes the authoritative state, the revision, the last command, the link session, and single-flight submit. `RoomLinkScope` in `packages/web/src/app/AppRoot.tsx` keeps a room's link alive across the room page and its subpages and releases it when the route leaves the room or the user changes.

## Audio-playback lock

Trace the affected viewer, phase and action key. Distinguish a blocked
press from a submitted command that the engine rejected.

1. **Host actions:** find the game's `applyAudioPlaybackLock` call in
   `packages/web/src/games/` (for example, [Werewolf host management](../../../../packages/web/src/games/werewolf/room/createWerewolfHostManagement.ts)).
   Compare the action before and after the [shared lock](../../../../packages/web/src/features/room/model/audioPlaybackLock.ts).
   During playback an enabled, non-exempt action loses its handler and gains
   the lock reason. Already blocked actions keep their reason; idle playback
   leaves the model unchanged. Check the game's `exemptActionKeys`: a read-only
   action sends no command, writes no flow progress and starts no capture or share.
2. **Shared steps and seat picks:** check `isNarrationSuspended`. Even with
   playback idle, an unanswered host resume prompt can hold these controls.
   For unexpected playback transitions trace the [room audio orchestrator](../../../../packages/web/src/features/room/audio/RoomAudioOrchestrator.ts).
3. **Submitted commands:** inspect the game's command policy at
   [guardNarrationHold](../../../../packages/game-engine/src/platform/audio/narrationHold.ts).
   Playback holds non-exempt commands. A pending queue alone does not prove
   a hold, and an empty queue does not rule one out.

Use the [client tests](../../../../packages/web/src/features/room/model/__tests__/audioPlaybackLock.test.ts)
and [engine contract](../../../../packages/game-engine/src/platform/audio/__tests__/narrationHold.contract.test.ts)
as controls, not proof that the affected game calls either guard.
