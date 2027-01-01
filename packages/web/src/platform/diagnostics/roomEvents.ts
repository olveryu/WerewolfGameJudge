import type { LinkRoom, LinkStatus, WaitingCause } from '@/platform/realtime/types';
import { writeRoomDiagnostic } from '@/utils/logger';

export type RoomContext = Pick<LinkRoom<string>, 'roomCode' | 'roomId' | 'gameType'>;

export const BGM_STAGES = [
  'requested',
  'started',
  'progress',
  'stalled',
  'recovered',
  'failed',
  'paused',
  'stopped',
  'context',
] as const;

/** Playback observations, never a media URL or a claim that sound was audible. */
export interface BgmSignal {
  bgmStage: (typeof BGM_STAGES)[number];
  bgmTrack: string | undefined;
  audioContextState: string;
  volumePercent: number;
  positionMs?: number;
  trackDurationMs?: number;
  mediaReadyState?: number;
  mediaPaused?: boolean;
  visible: boolean;
}

export type BgmObserver = (signal: BgmSignal) => void;
export type RoomActionBlockReason =
  | 'busy'
  | 'disabled'
  | 'narration'
  | 'pending'
  | WaitingCause
  | Exclude<LinkStatus['kind'], 'live' | 'waiting'>;

/** Media facts only. The room owns the batch identity. */
export type PlaybackSignal =
  | { kind: 'playbackStarted' | 'interrupted' }
  | {
      kind: 'stalled' | 'failed';
      stage: 'loading' | 'starting' | 'playing';
      durationMs: number;
      positionMs: number;
      readyState: number;
      paused: boolean;
    };

type RoomEvent =
  | { type: 'room.bgm.playback'; signal: BgmSignal }
  | { type: 'room.link.changed'; phase: LinkStatus['kind']; cause?: WaitingCause }
  | { type: 'room.visibility.changed'; visible: boolean }
  | { type: 'room.sync.completed'; revision: number }
  | {
      type: 'room.interaction.checkpoint';
      taskId?: string;
      revision: number;
      stage: 'mounted' | 'confirm' | 'guarded' | 'armed' | 'reading' | 'resume';
    }
  | { type: 'room.command.sent' | 'room.command.replayed'; commandId: string; taskId?: string }
  | {
      type: 'room.command.settled';
      taskId?: string;
      commandId: string;
      outcome:
        | 'success'
        | 'domainRejected'
        | 'rejected'
        | 'unavailable'
        | 'undelivered'
        | 'cancelled'
        | 'protocolError';
      cause?: 'network' | 'timeout' | 'server' | 'throttled';
      revision?: number;
      durationMs?: number;
    }
  | {
      type: 'room.action.ready' | 'room.action.blocked';
      taskId?: string;
      revision: number;
      reason?: RoomActionBlockReason;
    }
  | {
      type: 'room.audio.started' | 'room.audio.completed' | 'room.audio.ackRequested';
      audioBatchId: number;
    }
  | { type: 'room.audio.acknowledged'; audioBatchId: number; commandId: string; revision: number }
  | {
      type:
        | `room.audio.${PlaybackSignal['kind']}`
        | 'room.audio.retryRequested'
        | 'room.audio.recovered';
      audioBatchId: number;
      signal?: PlaybackSignal;
      retryCount: number;
    };

// Never spread a room, frame or dispatch result: structural typing permits additional fields.
export function recordRoomEvent(
  { roomCode, roomId, gameType }: RoomContext,
  event: RoomEvent,
): void {
  const context = { roomCode, roomId, gameType, event: event.type };
  switch (event.type) {
    case 'room.bgm.playback': {
      const signal = event.signal;
      return writeRoomDiagnostic({
        ...context,
        bgmStage: signal.bgmStage,
        bgmTrack: signal.bgmTrack,
        audioContextState: signal.audioContextState,
        volumePercent: signal.volumePercent,
        positionMs: signal.positionMs,
        trackDurationMs: signal.trackDurationMs,
        mediaReadyState: signal.mediaReadyState,
        mediaPaused: signal.mediaPaused,
        visible: signal.visible,
      });
    }
    case 'room.link.changed':
      return writeRoomDiagnostic({ ...context, phase: event.phase, cause: event.cause });
    case 'room.visibility.changed':
      return writeRoomDiagnostic({ ...context, visible: event.visible });
    case 'room.sync.completed':
      return writeRoomDiagnostic({ ...context, revision: event.revision });
    case 'room.interaction.checkpoint':
      return writeRoomDiagnostic({
        ...context,
        revision: event.revision,
        stage: event.stage,
        taskId: event.taskId,
      });
    case 'room.command.sent':
    case 'room.command.replayed':
      return writeRoomDiagnostic({ ...context, commandId: event.commandId, taskId: event.taskId });
    case 'room.command.settled':
      return writeRoomDiagnostic({
        ...context,
        commandId: event.commandId,
        outcome: event.outcome,
        taskId: event.taskId,
        cause: event.cause,
        revision: event.revision,
        durationMs: event.durationMs,
      });
    case 'room.action.ready':
    case 'room.action.blocked':
      return writeRoomDiagnostic({
        ...context,
        revision: event.revision,
        reason: event.reason,
        taskId: event.taskId,
      });
    case 'room.audio.started':
    case 'room.audio.completed':
    case 'room.audio.ackRequested':
      return writeRoomDiagnostic({ ...context, audioBatchId: event.audioBatchId });
    case 'room.audio.playbackStarted':
    case 'room.audio.interrupted':
    case 'room.audio.stalled':
    case 'room.audio.failed':
    case 'room.audio.retryRequested':
    case 'room.audio.recovered': {
      const { signal, audioBatchId, retryCount } = event;
      const batch = { ...context, audioBatchId, retryCount };
      if (signal?.kind !== 'failed' && signal?.kind !== 'stalled')
        return writeRoomDiagnostic(batch);
      return writeRoomDiagnostic({
        ...batch,
        audioStage: signal.stage,
        durationMs: signal.durationMs,
        positionMs: signal.positionMs,
        mediaReadyState: signal.readyState,
        mediaPaused: signal.paused,
      });
    }
    case 'room.audio.acknowledged':
      return writeRoomDiagnostic({
        ...context,
        audioBatchId: event.audioBatchId,
        commandId: event.commandId,
        revision: event.revision,
      });
  }
}
