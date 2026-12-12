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
  AvalonState,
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

/** Phases between dawn and the end of the game: music is under manual host control only. */
const AVALON_DAY_PHASES: ReadonlySet<AvalonPhaseKind> = new Set<AvalonPhaseKind>([
  'nominate',
  'vote',
  'voteResult',
  'quest',
  'lady',
  'assassin',
]);

/**
 * BGM lifecycle derived from authoritative state:
 * - auto: night narration plus its dawn tail (the engine advances phase to nominate
 *   before queueing night_end, so the tail is observable only through isAudioPlaying);
 * - manual: day phases; the host's play/pause choice survives phase changes;
 * - off: lobby / identity viewing / ended.
 */
export function resolveAvalonBgmLifecycle(state: AvalonState): RoomBgmLifecycle {
  if (state.phase.kind === 'night' || state.isAudioPlaying) return 'auto';
  return AVALON_DAY_PHASES.has(state.phase.kind) ? 'manual' : 'off';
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
    playEffect: (effect) => audio.playEffect(effect.audioKey, effect.isEndAudio),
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
