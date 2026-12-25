/**
 * useAvalonAudioOrchestration — the platform `useRoomAudioOrchestration`
 * bound to the Avalon session. Only Avalon's ports live here:
 * - player: AvalonAudioPlayer.playEffect, batch preload before playback,
 *   a missing clip is a fail-fast asset error;
 * - ack: `avalon.audio.ack`;
 * - BGM lifecycle: `resolveAvalonBgmLifecycle`, shared with `useRoomBgmControl`.
 * The shared core recovers complete authoritative batches in every phase.
 */

import type {
  AudioEffect,
  AvalonPhaseKind,
  AvalonPublicCommand,
  AvalonView,
} from '@game-judge/game-engine/games/avalon/public';
import { useMemo } from 'react';

import type { RoomAudioPlayerPort } from '@/features/room/audio/RoomAudioOrchestrator';
import {
  type RoomAudioOrchestration,
  useRoomAudioOrchestration,
} from '@/features/room/audio/useRoomAudioOrchestration';
import type { RoomBgmLifecycle } from '@/features/room/audio/useRoomBgmControl';
import { log } from '@/utils/logger';

import type { AvalonAudioRuntime } from '../../audio/AvalonAudioPlayer';
import type { AvalonRoomSession } from '../../model/AvalonRoomSession';

export const avalonAudioLog = log.extend('AvalonAudio');

/**
 * Lifecycle of every engine phase. The `satisfies` clause makes the mapping exhaustive: a phase
 * added to AVALON_PHASES fails to compile until its music behaviour is decided here.
 * - auto: the night;
 * - manual: every day phase between dawn and the end; the host's play/pause choice survives
 *   phase changes;
 * - off: lobby / identity viewing / ended.
 */
const AVALON_PHASE_BGM_LIFECYCLE = {
  lobby: 'off',
  viewing: 'off',
  night: 'auto',
  nominate: 'manual',
  vote: 'manual',
  voteResult: 'manual',
  quest: 'manual',
  questResult: 'manual',
  lady: 'manual',
  assassin: 'manual',
  ended: 'off',
} as const satisfies Record<AvalonPhaseKind, RoomBgmLifecycle>;

/**
 * BGM lifecycle derived from authoritative state. Pending narration is always auto: the engine
 * advances phase to nominate before queueing night_end, so the dawn tail is observable only
 * through isAudioPlaying.
 */
export function resolveAvalonBgmLifecycle(
  state: Pick<AvalonView, 'phase' | 'isAudioPlaying'>,
): RoomBgmLifecycle {
  return state.isAudioPlaying ? 'auto' : AVALON_PHASE_BGM_LIFECYCLE[state.phase];
}

interface UseAvalonAudioOrchestrationDeps {
  readonly session: AvalonRoomSession;
  readonly isHost: boolean;
  readonly audio: AvalonAudioRuntime;
}

const ackCommand = (audioBatchId: number): AvalonPublicCommand => ({
  type: 'avalon.audio.ack',
  audioBatchId,
});

function createAvalonPlayerPort(
  audio: AvalonAudioRuntime,
): RoomAudioPlayerPort<AudioEffect> & { readonly stopNarration: () => void } {
  return {
    playEffect: (effect, observe) => audio.playEffect(effect.audioKey, effect.isEndAudio, observe),
    stopBgm: audio.stopBgm,
    stopNarration: audio.stopNarration,
    prepareQueue: () => {
      audio.preload();
      return Promise.resolve();
    },
  };
}

export function useAvalonAudioOrchestration({
  session,
  isHost,
  audio,
}: UseAvalonAudioOrchestrationDeps): RoomAudioOrchestration {
  const player = useMemo(() => createAvalonPlayerPort(audio), [audio]);
  return useRoomAudioOrchestration({
    session,
    isHost,
    player,
    ackCommand,
    ackLabel: '播报确认',
    logger: avalonAudioLog,
    resolveBgmLifecycle: resolveAvalonBgmLifecycle,
  });
}
