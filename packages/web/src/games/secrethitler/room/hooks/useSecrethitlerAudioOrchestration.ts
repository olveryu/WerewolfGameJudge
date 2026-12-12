import type {
  AudioEffect,
  SecrethitlerCommand,
  SecrethitlerPhaseKind,
  SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';
import { useMemo } from 'react';

import type { RoomAudioPlayerPort } from '@/features/room/audio/RoomAudioOrchestrator';
import {
  type RoomAudioOrchestration,
  useRoomAudioOrchestration,
} from '@/features/room/audio/useRoomAudioOrchestration';
import type { RoomBgmLifecycle } from '@/features/room/audio/useRoomBgmControl';
import { log } from '@/utils/logger';

import type { SecrethitlerAudioRuntime } from '../../audio/secrethitlerAudioRuntime';
import type { SecrethitlerRoomSession } from '../../model/SecrethitlerRoomSession';

export const secrethitlerAudioLog = log.extend('SecrethitlerAudio');
const ackCommand = (audioBatchId: number): SecrethitlerCommand => ({
  type: 'secrethitler.audio.ack',
  audioBatchId,
});

/**
 * Lifecycle of every engine phase. The `satisfies` clause makes the mapping exhaustive: a phase
 * added to SECRETHITLER_PHASES fails to compile until its music behaviour is decided here.
 * - auto: the night;
 * - manual: every phase between dawn and the end;
 * - off: lobby / identity viewing / ended.
 */
const SECRETHITLER_PHASE_BGM_LIFECYCLE = {
  lobby: 'off',
  viewing: 'off',
  night: 'auto',
  election: 'manual',
  voting: 'manual',
  legislativePresident: 'manual',
  legislativeChancellor: 'manual',
  vetoResponse: 'manual',
  publicResult: 'manual',
  executive: 'manual',
  investigationResult: 'manual',
  ended: 'off',
} as const satisfies Record<SecrethitlerPhaseKind, RoomBgmLifecycle>;

/** BGM lifecycle, shared with `useRoomBgmControl`; pending narration is always automatic. */
export function resolveSecrethitlerBgmLifecycle(state: SecrethitlerState): RoomBgmLifecycle {
  return state.isAudioPlaying ? 'auto' : SECRETHITLER_PHASE_BGM_LIFECYCLE[state.phase.kind];
}

/** Binds required first-night narration to the same lifecycle as Avalon and Werewolf. */
export function useSecrethitlerAudioOrchestration({
  session,
  isHost,
  audio,
}: {
  readonly session: SecrethitlerRoomSession;
  readonly isHost: boolean;
  readonly audio: SecrethitlerAudioRuntime;
}): RoomAudioOrchestration {
  const player = useMemo(
    (): RoomAudioPlayerPort<AudioEffect> & { readonly stopNarration: () => void } => ({
      playEffect: audio.playEffect,
      stopBgm: audio.stopBgm,
      stopNarration: audio.stopNarration,
      prepareQueue: () => {
        audio.preload();
        return Promise.resolve();
      },
    }),
    [audio],
  );
  return useRoomAudioOrchestration({
    session,
    isHost,
    player,
    ackCommand,
    ackLabel: '播报确认',
    logger: secrethitlerAudioLog,
    resolveBgmLifecycle: resolveSecrethitlerBgmLifecycle,
  });
}
