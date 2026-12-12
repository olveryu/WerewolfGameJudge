import type {
  AudioEffect,
  SecrethitlerCommand,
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
 * BGM lifecycle, shared with `useRoomBgmControl`: automatic during the night and its narration,
 * off in the lobby, identity viewing and the end, manual in every other phase.
 */
export function resolveSecrethitlerBgmLifecycle(state: SecrethitlerState): RoomBgmLifecycle {
  if (state.phase.kind === 'night' || state.isAudioPlaying) return 'auto';
  return state.phase.kind === 'lobby' ||
    state.phase.kind === 'viewing' ||
    state.phase.kind === 'ended'
    ? 'off'
    : 'manual';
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
