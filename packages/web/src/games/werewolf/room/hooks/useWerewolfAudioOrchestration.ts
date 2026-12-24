/**
 * useWerewolfAudioOrchestration — the platform `useRoomAudioOrchestration`
 * bound to the Werewolf session. Only Werewolf's ports live here:
 * - player: effects on WerewolfAudioRuntime, with public-board narration preloaded before playback;
 * - ack: `werewolf.audio.ack`;
 * - BGM lifecycle: `resolveWerewolfBgmLifecycle`, shared with `useRoomBgmControl`.
 * The shared core recovers complete authoritative batches in every phase.
 */

import {
  type AudioEffect,
  GameStatus,
  type WerewolfPublicCommand,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { useMemo } from 'react';

import type { RoomAudioPlayerPort } from '@/features/room/audio/RoomAudioOrchestrator';
import {
  type RoomAudioOrchestration,
  useRoomAudioOrchestration,
} from '@/features/room/audio/useRoomAudioOrchestration';
import type { RoomBgmLifecycle } from '@/features/room/audio/useRoomBgmControl';
import type { WerewolfAudioRuntime } from '@/games/werewolf/audio/WerewolfAudioPlayer';
import type { WerewolfRoomSession } from '@/games/werewolf/model/WerewolfRoomSession';
import { log } from '@/utils/logger';

export const werewolfRuntimeLog = log.extend('WerewolfRuntime');

/**
 * Lifecycle of every game status. The `satisfies` clause makes the mapping exhaustive: a status
 * added to GameStatus fails to compile until its music behaviour is decided here. Only the night
 * is automatic; Werewolf has no daytime music control, so every other status is off.
 */
const WEREWOLF_STATUS_BGM_LIFECYCLE = {
  [GameStatus.Unseated]: 'off',
  [GameStatus.Seated]: 'off',
  [GameStatus.Assigned]: 'off',
  [GameStatus.Ready]: 'off',
  [GameStatus.Ongoing]: 'auto',
  [GameStatus.Day]: 'off',
  [GameStatus.Ended]: 'off',
} as const satisfies Record<GameStatus, RoomBgmLifecycle>;

/**
 * BGM lifecycle, shared with `useRoomBgmControl`. Pending narration is always automatic:
 * END_NIGHT leaves Ongoing before the tail batch with night_end plays, so the dawn tail is
 * visible only through isAudioPlaying.
 */
export function resolveWerewolfBgmLifecycle(
  state: Pick<WerewolfView, 'status' | 'isAudioPlaying'>,
): RoomBgmLifecycle {
  return state.isAudioPlaying ? 'auto' : WEREWOLF_STATUS_BGM_LIFECYCLE[state.status];
}

interface UseWerewolfAudioOrchestrationDeps {
  readonly session: WerewolfRoomSession;
  readonly isHost: boolean;
  readonly audio: WerewolfAudioRuntime;
}

const ackCommand = (audioBatchId: number): WerewolfPublicCommand => ({
  type: 'werewolf.audio.ack',
  audioBatchId,
});

function createWerewolfPlayerPort(
  audio: WerewolfAudioRuntime,
  session: WerewolfRoomSession,
): RoomAudioPlayerPort<AudioEffect> & { readonly stopNarration: () => void } {
  return {
    playEffect: (effect, observe) => audio.playEffect(effect.audioKey, effect.isEndAudio, observe),
    stopBgm: audio.stopBgm,
    stopNarration: audio.stopNarration,
    prepareQueue: () => {
      const snapshot = session.getSnapshot();
      if (snapshot.phase !== 'ready') {
        throw new Error('[FAIL-FAST] Werewolf audio preload requires a ready session');
      }
      audio.preload(snapshot.room.state.templateRoles);
      return Promise.resolve();
    },
  };
}

export function useWerewolfAudioOrchestration({
  session,
  isHost,
  audio,
}: UseWerewolfAudioOrchestrationDeps): RoomAudioOrchestration {
  const player = useMemo(() => createWerewolfPlayerPort(audio, session), [audio, session]);
  return useRoomAudioOrchestration({
    session,
    isHost,
    player,
    ackCommand,
    ackLabel: '播报确认',
    logger: werewolfRuntimeLog,
    resolveBgmLifecycle: resolveWerewolfBgmLifecycle,
  });
}
