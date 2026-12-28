/**
 * RoomAudioOrchestrator — framework-agnostic host audio lifecycle core.
 *
 * The single implementation of the client audio protocol for every game with narration audio.
 * Games supply a player port (what sound an effect makes) and an ack port (their durable
 * `audio.ack` dispatch); all lifecycle decisions live here.
 *
 * Responsibilities:
 * - Reactively watch the queue source → play pending effects in order → ack.
 * - The ack is one durable room command: `RoomLink` persists it, replays it across sockets and
 *   settles the promise only with the server decision. The orchestrator therefore has no
 *   retry, reconnect or online-event logic of its own.
 * - After a successful ack, re-check the queue source and chain-play any new queue the ack's
 *   progression produced.
 * - Re-entry and playback failures require a gesture to resume the authoritative batch.
 *   Every cue must finish before its batch can be acknowledged, regardless of game phase.
 *
 * Boundary constraints:
 * - Only active for the host (plays only when isHost() === true).
 * - Not reusable after dispose(); create a new instance per mounted room.
 *
 * @remarks #isPlayingEffects re-entry guard: one playback runs at a time — reactive or resumed —
 *   and the guard stays held while a durable ack awaits its decision so a reconnect or a snapshot
 *   republish cannot start a second playback of the same batch. MAX iterations = 20 bounds
 *   chained queues.
 */

import { NIGHT_END_AUDIO_KEY } from '@game-judge/game-engine/platform/audio';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import type { PlaybackObserver } from '@/features/product/model/AudioClip';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import { recordRoomEvent } from '@/platform/diagnostics/roomEvents';
import type { DispatchOutcome } from '@/platform/realtime/types';
import type { Logger } from '@/utils/logger';

/** The queue view of room state the lifecycle reads from a snapshot. */
export interface RoomAudioQueueSnapshot<TEffect> {
  readonly pendingAudioEffects: readonly TEffect[];
  readonly isAudioPlaying: boolean;
  /** Id of the batch in `pendingAudioEffects`; the ack names it so a replayed ack cannot clear a later batch. */
  readonly audioBatchId: number;
}

/** Queue source port (adapts a game's room link). */
export interface RoomAudioQueueSource<TEffect> {
  getSnapshot(): RoomAudioQueueSnapshot<TEffect> | null;
  subscribe(listener: (snapshot: RoomAudioQueueSnapshot<TEffect> | null) => void): () => void;
}

/**
 * Player port: game-owned playback. `playEffect` resolves only when the clip finished,
 * and rejects on cancellation, missing assets or playback failure.
 * `stopBgm` is the shared dawn timing hook, called right before NIGHT_END_AUDIO_KEY plays.
 */
export interface RoomAudioPlayerPort<TEffect> {
  playEffect(effect: TEffect, observe: PlaybackObserver): Promise<void>;
  /** Stops host background music immediately; must be idempotent. */
  stopBgm(): void;
  /** Optional batch preparation (asset preload) before sequential playback. */
  prepareQueue?(effects: readonly TEffect[]): Promise<void>;
}

/** Ack port: dispatches the game's durable audio ack command for one batch. */
export interface RoomAudioAckPort<TState extends BaseGameState<string>> {
  dispatch(audioBatchId: number): Promise<DispatchOutcome<TState>>;
}

/** Logger port: the game's named runtime logger. */
export type RoomAudioLogger = Pick<Logger, 'info' | 'warn'>;

export interface RoomAudioOrchestratorDeps<TEffect, TState extends BaseGameState<string>> {
  queueSource: RoomAudioQueueSource<TEffect>;
  player: RoomAudioPlayerPort<TEffect>;
  ack: RoomAudioAckPort<TState>;
  /** Whether currently host (lazy-evaluated). */
  isHost: () => boolean;
  readonly roomCode: string;
  readonly roomId: string;
  readonly gameType: string;
  logger: RoomAudioLogger;
  /** Error pipeline hook for playback failures caught by the core. */
  onError: (error: unknown, label: string) => void;
  onResumeRequiredChange: () => void;
}

const MAX_CHAINED_QUEUES = 20;

export class RoomAudioOrchestrator<
  TEffect extends { readonly audioKey: string },
  TState extends BaseGameState<string>,
> {
  readonly #deps: RoomAudioOrchestratorDeps<TEffect, TState>;
  #isPlayingEffects = false;
  #needsResume = false;
  #retryBatch: number | null = null;
  #retryCount = 0;
  #awaitingEntryGesture = false;
  #disposed = false;
  #playedBatchId: number | null = null;
  #acknowledgedBatchId: number | null = null;
  #unsubscribeRoom: (() => void) | null = null;

  constructor(deps: RoomAudioOrchestratorDeps<TEffect, TState>) {
    this.#deps = deps;
    this.#unsubscribeRoom = deps.queueSource.subscribe((snapshot) => {
      if (snapshot === null || !this.#isActive()) return;
      if (!snapshot.isAudioPlaying) {
        this.#retryBatch = null;
        this.#retryCount = 0;
        this.#playedBatchId = null;
        this.#acknowledgedBatchId = null;
        if (!this.#awaitingEntryGesture) this.setNeedsResume(false);
      } else if (!this.#needsResume) {
        void this.#playPendingAudioEffects(snapshot).catch((error: unknown) => {
          this.#deps.onError(error, '语音播报');
        });
      }
    });
  }

  /** Whether re-entry or a failed batch requires a new playback gesture. */
  get needsResume(): boolean {
    return this.#needsResume;
  }

  /** Distinguish re-entry from a failed clip or a completed batch awaiting confirmation. */
  get recovery(): 'entry' | 'playback' | 'confirmation' | null {
    if (!this.#needsResume) return null;
    if (this.#retryBatch === null) return 'entry';
    return this.#playedBatchId === this.#retryBatch ? 'confirmation' : 'playback';
  }

  /** A retained retry is not proof that the current room still awaits this acknowledgement. */
  get confirmationBatchId(): number | null {
    if (!this.#isActive() || this.recovery !== 'confirmation') return null;
    const queue = this.#deps.queueSource.getSnapshot();
    return queue?.isAudioPlaying && queue.audioBatchId === this.#retryBatch
      ? this.#retryBatch
      : null;
  }

  /** Initializes recovery on entry and publishes subsequent recovery transitions. */
  setNeedsResume(value: boolean): void {
    if (this.#needsResume === value) return;
    this.#needsResume = value;
    this.#deps.onResumeRequiredChange();
  }

  /** Keep playback gated until the returning host supplies an audio gesture. */
  requireEntryGesture(): void {
    this.#awaitingEntryGesture = true;
    this.setNeedsResume(true);
  }

  /** Stop observing the queue when the link epoch ends. */
  dispose(): void {
    this.#disposed = true;
    this.#unsubscribeRoom?.();
    this.#unsubscribeRoom = null;
  }

  /**
   * Dispatch the durable audio ack for `audioBatchId` and wait for the server decision.
   */
  async #dispatchAudioAck(audioBatchId: number): Promise<DispatchOutcome<TState>> {
    const context = { roomCode: this.#deps.roomCode, audioBatchId };
    recordRoomEvent(this.#deps, { type: 'room.audio.ackRequested', audioBatchId });
    const outcome = await this.#deps.ack.dispatch(audioBatchId);
    if (outcome.kind === 'cancelled') {
      this.#deps.logger.info('Audio ack cancelled with its link epoch', context);
    } else if (!isSuccessfulRoomCommand(outcome)) {
      this.#deps.logger.warn('Audio ack was rejected', {
        ...context,
        commandId: outcome.commandId,
        reason: getRoomCommandFailureReason(outcome),
      });
    } else {
      recordRoomEvent(this.#deps, {
        type: 'room.audio.acknowledged',
        audioBatchId,
        commandId: outcome.commandId,
        revision: outcome.snapshot.revision,
      });
    }
    return outcome;
  }

  /**
   * Resumes the current authoritative batch under the same guard as normal playback.
   * A completed batch awaiting a successful acknowledgement is not played a second time.
   */
  async resumeInterrupted(): Promise<void> {
    if (!this.#needsResume || !this.#isActive()) return;
    this.#awaitingEntryGesture = false;
    const snapshot = this.#deps.queueSource.getSnapshot();
    if (snapshot === null || !snapshot.isAudioPlaying) {
      this.setNeedsResume(false);
      this.#deps.logger.info('Narration already cleared before resume', {
        roomCode: this.#deps.roomCode,
      });
      return;
    }
    if (this.#retryBatch === snapshot.audioBatchId) {
      this.#retryCount++;
      recordRoomEvent(this.#deps, {
        type: 'room.audio.retryRequested',
        audioBatchId: snapshot.audioBatchId,
        retryCount: this.#retryCount,
      });
    }
    await this.#playPendingAudioEffects(snapshot);
  }

  /**
   * Host reactively plays the pending batch, acks it by id, then re-checks for a chained
   * batch produced by the ack's progression (the source emission during playback was skipped
   * by the re-entry guard).
   */
  async #playPendingAudioEffects(batch: RoomAudioQueueSnapshot<TEffect>): Promise<void> {
    if (
      this.#isPlayingEffects ||
      !this.#isActive() ||
      this.#acknowledgedBatchId === batch.audioBatchId
    )
      return;
    this.#isPlayingEffects = true;
    this.setNeedsResume(false);
    try {
      await this.#playBatches(batch);
    } catch (error) {
      if (!this.#isActive()) return;
      // A temporary non-ready link is not evidence that the batch was cleared.
      this.setNeedsResume(this.#deps.queueSource.getSnapshot()?.isAudioPlaying !== false);
      throw error;
    } finally {
      this.#isPlayingEffects = false;
    }
  }

  #isActive(): boolean {
    return !this.#disposed && this.#deps.isHost();
  }

  #superseded(audioBatchId: number): boolean {
    const latest = this.#deps.queueSource.getSnapshot();
    return latest !== null && (!latest.isAudioPlaying || latest.audioBatchId !== audioBatchId);
  }

  async #playBatch(batch: RoomAudioQueueSnapshot<TEffect>): Promise<void> {
    const { player, roomCode } = this.#deps;
    let reported = false;
    let started = false;
    const observe: PlaybackObserver = (signal) => {
      if (!this.#isActive()) return;
      if (signal.kind === 'playbackStarted') {
        if (started) return;
        started = true;
      }
      if (signal.kind === 'failed' || signal.kind === 'stalled') reported = true;
      recordRoomEvent(this.#deps, {
        type: `room.audio.${signal.kind}`,
        audioBatchId: batch.audioBatchId,
        signal,
        retryCount: this.#retryCount,
      });
    };
    try {
      if (batch.pendingAudioEffects.length === 0) {
        throw new Error(
          `[FAIL-FAST] Active narration batch is empty: ${roomCode}/${batch.audioBatchId}`,
        );
      }
      recordRoomEvent(this.#deps, { type: 'room.audio.started', audioBatchId: batch.audioBatchId });
      await player.prepareQueue?.(batch.pendingAudioEffects);
      for (const effect of batch.pendingAudioEffects) {
        if (!this.#isActive() || this.#superseded(batch.audioBatchId)) return;
        if (effect.audioKey === NIGHT_END_AUDIO_KEY) player.stopBgm();
        await player.playEffect(effect, observe);
      }
      if (!this.#isActive() || this.#superseded(batch.audioBatchId)) return;
      this.#playedBatchId = batch.audioBatchId;
      recordRoomEvent(this.#deps, {
        type: 'room.audio.completed',
        audioBatchId: batch.audioBatchId,
      });
    } catch (error) {
      if (!this.#isActive() || this.#superseded(batch.audioBatchId)) return;
      if (!reported)
        recordRoomEvent(this.#deps, {
          type: 'room.audio.failed',
          audioBatchId: batch.audioBatchId,
          retryCount: this.#retryCount,
        });
      throw error;
    }
  }

  /** Guard must already be held. Plays `batch`, acks it, chains strictly newer batches. */
  async #playBatches(batch: RoomAudioQueueSnapshot<TEffect>): Promise<void> {
    let current: RoomAudioQueueSnapshot<TEffect> | null = batch;
    let iteration = 0;

    while (current !== null && current.isAudioPlaying && this.#isActive()) {
      if (++iteration > MAX_CHAINED_QUEUES) {
        throw new Error(
          `[FAIL-FAST] Narration chain exceeded ${MAX_CHAINED_QUEUES} batches: ${this.#deps.roomCode}/${current.audioBatchId}`,
        );
      }
      const audioBatchId = current.audioBatchId;
      const retries = this.#retryBatch === audioBatchId ? this.#retryCount : 0;
      try {
        if (this.#playedBatchId !== audioBatchId) await this.#playBatch(current);
        if (!this.#isActive()) return;
        if (this.#superseded(audioBatchId)) {
          this.#retryBatch = null;
          this.#retryCount = 0;
          current = this.#deps.queueSource.getSnapshot();
          continue;
        }
        const ackResult = await this.#dispatchAudioAck(audioBatchId);
        if (!this.#isActive()) return;
        if (!isSuccessfulRoomCommand(ackResult)) {
          throw new Error(
            `Narration acknowledgement failed: ${this.#deps.roomCode}/${audioBatchId}: ${getRoomCommandFailureReason(ackResult)}`,
          );
        }
      } catch (error) {
        this.#retryBatch = audioBatchId;
        throw error;
      }
      if (retries > 0)
        recordRoomEvent(this.#deps, {
          type: 'room.audio.recovered',
          audioBatchId,
          retryCount: retries,
        });
      this.#retryBatch = null;
      this.#retryCount = 0;
      this.#acknowledgedBatchId = current.audioBatchId;
      current = this.#nextBatchAfter(current.audioBatchId);
    }
  }

  /** The batch to chain into after acking `ackedBatchId`, or null when nothing newer is pending. */
  #nextBatchAfter(ackedBatchId: number): RoomAudioQueueSnapshot<TEffect> | null {
    const snapshot = this.#deps.queueSource.getSnapshot();
    return snapshot !== null &&
      snapshot.audioBatchId > ackedBatchId &&
      snapshot.isAudioPlaying &&
      this.#isActive() &&
      !this.#needsResume
      ? snapshot
      : null;
  }
}
