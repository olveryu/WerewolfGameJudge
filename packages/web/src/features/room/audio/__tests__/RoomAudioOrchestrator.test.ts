/**
 * RoomAudioOrchestrator — batch-id acks and ack-recheck chaining.
 *
 * Every queued batch carries an `audioBatchId`; the ack names the batch it
 * played so a replayed ack can never clear a later batch. After a successful
 * ack the core re-reads the queue source once: a strictly newer batch id is
 * chain-played (its snapshot emission was skipped by the re-entry guard and no
 * later emission is guaranteed); the same id means the broadcast has not
 * arrived yet, so the loop stops without acking that batch a second time.
 *
 * The fake source below reproduces the chaining race: the ack's dispatch swaps
 * the authoritative snapshot synchronously (the way the real session applies
 * the committed snapshot before returning the outcome) and never emits again.
 */

import { NIGHT_END_AUDIO_KEY } from '@game-judge/game-engine/platform/audio';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';

import {
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
} from '@/test-utils/roomCommand';
import * as logger from '@/utils/logger';

import {
  RoomAudioOrchestrator,
  type RoomAudioPlayerPort,
  type RoomAudioQueueSnapshot,
  type RoomAudioQueueSource,
} from '../RoomAudioOrchestrator';

type TestEffect = { readonly audioKey: string };
type TestState = BaseGameState<'test'>;
type Snapshot = RoomAudioQueueSnapshot<TestEffect>;

const firstQueue: readonly TestEffect[] = [{ audioKey: 'night' }, { audioKey: 'evil_reveal' }];
const secondQueue: readonly TestEffect[] = [{ audioKey: 'merlin_reveal' }];

async function flushPlayback(): Promise<void> {
  for (let i = 0; i < 5; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** What the fake server leaves in the authoritative snapshot once an ack commits. */
type AckPlan = (ackedBatchId: number) => Snapshot;

function createHarness(
  onAck: AckPlan,
  playerOverrides: Partial<RoomAudioPlayerPort<TestEffect>> = {},
) {
  let snapshot: Snapshot | null = null;
  let listener: ((next: Snapshot | null) => void) | null = null;
  let emissionCount = 0;
  const playedKeys: string[] = [];
  const timeline: string[] = [];
  const preparedBatches: (readonly TestEffect[])[] = [];
  const ackedBatchIds: number[] = [];
  const onError = vi.fn();
  const onResumeRequiredChange = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn() };
  let isHost = true;

  const setQueue = (
    effects: readonly TestEffect[],
    audioBatchId: number,
    isAudioPlaying = effects.length > 0,
  ) => {
    snapshot = { pendingAudioEffects: effects, audioBatchId, isAudioPlaying };
  };

  const queueSource: RoomAudioQueueSource<TestEffect> = {
    getSnapshot: () => snapshot,
    subscribe: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
  };

  const dispatch = vi.fn(async (audioBatchId: number) => {
    ackedBatchIds.push(audioBatchId);
    snapshot = onAck(audioBatchId);
    return successfulRoomCommand(testRoomState('test'), `ack-${ackedBatchIds.length}`);
  });
  const orchestrator = new RoomAudioOrchestrator<TestEffect, TestState>({
    queueSource,
    player: {
      playEffect: async (effect) => {
        playedKeys.push(effect.audioKey);
        timeline.push(`play:${effect.audioKey}`);
      },
      stopBgm: () => {
        timeline.push('stopBgm');
      },
      prepareQueue: async (effects) => {
        preparedBatches.push(effects);
      },
      ...playerOverrides,
    },
    ack: { dispatch },
    isHost: () => isHost,
    roomCode: 'test-room',
    roomId: 'room-instance',
    gameType: 'test',
    logger,
    onError,
    onResumeRequiredChange,
  });

  const emitCurrent = () => {
    emissionCount += 1;
    listener?.(snapshot);
  };

  return {
    orchestrator,
    setQueue,
    emitCurrent,
    getEmissionCount: () => emissionCount,
    playedKeys,
    timeline,
    preparedBatches,
    ackedBatchIds,
    dispatch,
    logger,
    onError,
    onResumeRequiredChange,
    setIsHost: (value: boolean) => {
      isHost = value;
    },
  };
}

/** Ack of batch 1 progresses the game into batch 2 (second queue); any later ack drains. */
const progressIntoSecondQueue: AckPlan = (ackedBatchId) =>
  ackedBatchId === 1
    ? { pendingAudioEffects: secondQueue, audioBatchId: 2, isAudioPlaying: true }
    : { pendingAudioEffects: [], audioBatchId: ackedBatchId, isAudioPlaying: false };

/** Ack clears the batch it names and nothing follows. */
const drainAckedBatch: AckPlan = (ackedBatchId) => ({
  pendingAudioEffects: [],
  audioBatchId: ackedBatchId,
  isAudioPlaying: false,
});

describe('RoomAudioOrchestrator batch-id acks', () => {
  it('does not acknowledge until required batch preparation succeeds', async () => {
    const prepareQueue = vi
      .fn<NonNullable<RoomAudioPlayerPort<TestEffect>['prepareQueue']>>()
      .mockRejectedValueOnce(new Error('Voice initialization failed'))
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, {
      prepareQueue,
    });
    harness.setQueue(firstQueue, 7);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.ackedBatchIds).toEqual([]);
    expect(harness.orchestrator.needsResume).toBe(true);
    harness.emitCurrent();
    await flushPlayback();
    expect(prepareQueue).toHaveBeenCalledOnce();
    await harness.orchestrator.resumeInterrupted();
    expect(harness.ackedBatchIds).toEqual([7]);
    harness.orchestrator.dispose();
  });

  it('does not acknowledge failed required electronic narration and retries the retained batch', async () => {
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockRejectedValueOnce(new Error('Audio permission denied'))
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 7);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.ackedBatchIds).toEqual([]);
    expect(harness.orchestrator.needsResume).toBe(true);
    harness.emitCurrent();
    await flushPlayback();
    expect(playEffect).toHaveBeenCalledOnce();
    await harness.orchestrator.resumeInterrupted();
    expect(harness.ackedBatchIds).toEqual([7]);
    harness.orchestrator.dispose();
  });

  it('reports playback failures by room and batch without publishing cue keys', async () => {
    using checkpoints = vi.spyOn(logger, 'writeRoomDiagnostic');
    const error = new Error('Playback failed');
    const harness = createHarness(drainAckedBatch, {
      playEffect: vi.fn().mockRejectedValue(error),
    });
    harness.setQueue(firstQueue, 7);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.ackedBatchIds).toEqual([]);
    expect(harness.onError).toHaveBeenCalledWith(error, '语音播报');
    const failure = checkpoints.mock.calls.at(-1)?.[0];
    expect(failure).toMatchObject({
      event: 'room.audio.failed',
      roomCode: 'test-room',
      audioBatchId: 7,
    });
    expect(failure).not.toHaveProperty('audioKey');
    harness.orchestrator.dispose();
  });

  it('requires a host retry after a stall and reports recovery only after the batch is acknowledged', async () => {
    using checkpoints = vi.spyOn(logger, 'writeRoomDiagnostic');
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockImplementationOnce(async (_, observe) => {
        observe({
          kind: 'stalled',
          stage: 'starting',
          positionMs: 0,
          durationMs: 10000,
          readyState: 4,
          paused: true,
        });
        throw new Error('stalled');
      })
      .mockImplementation(async (_, observe) => observe({ kind: 'playbackStarted' }));
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 7);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.orchestrator.recovery).toBe('playback');
    expect(harness.dispatch).not.toHaveBeenCalled();
    await Promise.all([
      harness.orchestrator.resumeInterrupted(),
      harness.orchestrator.resumeInterrupted(),
    ]);
    expect(harness.ackedBatchIds).toEqual([7]);
    const events = checkpoints.mock.calls.map(([fields]) => fields);
    expect(events.map((event) => event.event)).toEqual([
      'room.audio.started',
      'room.audio.stalled',
      'room.audio.retryRequested',
      'room.audio.started',
      'room.audio.playbackStarted',
      'room.audio.completed',
      'room.audio.ackRequested',
      'room.audio.acknowledged',
      'room.audio.recovered',
    ]);
    expect(events[1]).toMatchObject({
      audioBatchId: 7,
      audioStage: 'starting',
      positionMs: 0,
      mediaPaused: true,
    });
    expect(events.at(-1)).toMatchObject({ retryCount: 1 });
    harness.orchestrator.dispose();
  });

  it('acks the batch it played with that batch id', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.setQueue(firstQueue, 7);

    harness.emitCurrent();
    await flushPlayback();

    expect(harness.playedKeys).toEqual(['night', 'evil_reveal']);
    expect(harness.ackedBatchIds).toEqual([7]);

    harness.orchestrator.dispose();
  });

  it('chain-plays a strictly newer batch found after the ack and acks it by its own id', async () => {
    const harness = createHarness(progressIntoSecondQueue);
    harness.setQueue(firstQueue, 1);

    // The one and only snapshot emission: it starts the first batch.
    harness.emitCurrent();
    await flushPlayback();

    // First batch played, then the recheck found batch 2 and chain-played
    // it — no second emission ever arrived.
    expect(harness.getEmissionCount()).toBe(1);
    expect(harness.playedKeys).toEqual(['night', 'evil_reveal', 'merlin_reveal']);
    expect(harness.preparedBatches).toEqual([firstQueue, secondQueue]);
    expect(harness.ackedBatchIds).toEqual([1, 2]);

    harness.orchestrator.dispose();
  });

  it('stops without a second ack when the source still holds the acked batch', async () => {
    // The ack committed server-side but the cleared broadcast has not
    // arrived: the source still shows batch 1 with its effects pending.
    const harness = createHarness(() => ({
      pendingAudioEffects: firstQueue,
      audioBatchId: 1,
      isAudioPlaying: true,
    }));
    harness.setQueue(firstQueue, 1);

    harness.emitCurrent();
    await flushPlayback();
    harness.emitCurrent();
    await flushPlayback();

    expect(harness.playedKeys).toEqual(['night', 'evil_reveal']);
    expect(harness.ackedBatchIds).toEqual([1]);

    harness.orchestrator.dispose();
  });

  it('retries a rejected acknowledgement without replaying the completed batch', async () => {
    using checkpoints = vi.spyOn(logger, 'writeRoomDiagnostic');
    const harness = createHarness(drainAckedBatch);
    harness.dispatch.mockResolvedValueOnce(rejectedRoomCommand<TestState>('ack_rejected'));
    harness.setQueue(firstQueue, 5);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.onError).toHaveBeenCalledOnce();
    expect(harness.orchestrator.recovery).toBe('confirmation');
    expect(harness.orchestrator.needsResume).toBe(true);
    await harness.orchestrator.resumeInterrupted();
    expect(harness.ackedBatchIds).toEqual([5]);
    expect(harness.dispatch).toHaveBeenCalledTimes(2);
    expect(harness.playedKeys).toEqual(['night', 'evil_reveal']);
    const events = checkpoints.mock.calls.map(([fields]) => fields);
    expect(events.map((event) => event.event)).toEqual([
      'room.audio.started',
      'room.audio.completed',
      'room.audio.ackRequested',
      'room.audio.retryRequested',
      'room.audio.ackRequested',
      'room.audio.acknowledged',
      'room.audio.recovered',
    ]);
    expect(events.at(-2)).toMatchObject({ audioBatchId: 5, revision: 1, roomId: 'room-instance' });
    expect(JSON.stringify(events)).not.toContain('evil_reveal');
    harness.orchestrator.dispose();
  });

  it('only associates confirmation feedback with the active host and current played batch', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.dispatch.mockRejectedValueOnce(new Error('confirmation failed'));
    harness.setQueue(firstQueue, 5);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.orchestrator.confirmationBatchId).toBe(5);
    harness.setIsHost(false);
    expect(harness.orchestrator.confirmationBatchId).toBeNull();
    harness.setIsHost(true);
    harness.setQueue(secondQueue, 6);
    expect(harness.orchestrator.confirmationBatchId).toBeNull();
    harness.setQueue(firstQueue, 5);
    harness.orchestrator.dispose();
    expect(harness.orchestrator.confirmationBatchId).toBeNull();
  });

  it('does not reuse completion from a previous game after the queue resets', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.setQueue(firstQueue, 1);
    harness.emitCurrent();
    await flushPlayback();
    harness.setQueue([], 0);
    harness.emitCurrent();
    harness.setQueue(firstQueue, 1);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.playedKeys).toEqual(['night', 'evil_reveal', 'night', 'evil_reveal']);
    expect(harness.ackedBatchIds).toEqual([1, 1]);
    harness.orchestrator.dispose();
  });

  it('does not leave a recovery mark after an interrupted batch has been cleared', async () => {
    const playEffect = vi.fn<RoomAudioPlayerPort<TestEffect>['playEffect']>(async () => {
      harness.setQueue([], 0);
      harness.emitCurrent();
      throw new DOMException('game reset', 'AbortError');
    });
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 1);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.orchestrator.needsResume).toBe(false);
    expect(harness.onError).not.toHaveBeenCalled();
    expect(harness.ackedBatchIds).toEqual([]);
    harness.orchestrator.dispose();
  });

  it('drops remaining cues and the stale ack when another host advances the queue', async () => {
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockImplementationOnce(async () => {
        harness.setQueue(secondQueue, 2);
        harness.emitCurrent();
      })
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 1);
    harness.emitCurrent();
    await flushPlayback();
    expect(playEffect.mock.calls.map(([cue]) => cue.audioKey)).toEqual(['night', 'merlin_reveal']);
    expect(harness.ackedBatchIds).toEqual([2]);
    harness.orchestrator.dispose();
  });

  it('retries the full batch after a middle cue fails, without playing the remaining cues early', async () => {
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('missing clip'))
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue([...firstQueue, { audioKey: 'night_end' }], 7);
    harness.emitCurrent();
    await flushPlayback();
    expect(playEffect.mock.calls.map(([effect]) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
    ]);
    expect(harness.ackedBatchIds).toEqual([]);
    await harness.orchestrator.resumeInterrupted();
    expect(playEffect.mock.calls.map(([effect]) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
      'night',
      'evil_reveal',
      'night_end',
    ]);
    expect(harness.ackedBatchIds).toEqual([7]);
    harness.orchestrator.dispose();
  });

  it('fails fast for an active batch without cues instead of acknowledging it', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.setQueue([], 5, true);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.onError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '[FAIL-FAST] Active narration batch is empty: test-room/5',
      }),
      '语音播报',
    );
    expect(harness.ackedBatchIds).toEqual([]);
    harness.orchestrator.dispose();
  });

  it('does not play stale queue contents when the authoritative audio gate is open', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.setQueue(firstQueue, 5, false);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.playedKeys).toEqual([]);
    expect(harness.ackedBatchIds).toEqual([]);
    harness.orchestrator.dispose();
  });
});

describe('RoomAudioOrchestrator resume after rejoin', () => {
  it('holds a new narration batch until the entry gesture even if the room was initially quiet', async () => {
    const harness = createHarness(drainAckedBatch);
    harness.setQueue([], 1, false);
    harness.orchestrator.requireEntryGesture();
    harness.emitCurrent();
    expect(harness.orchestrator.needsResume).toBe(true);

    harness.setQueue(firstQueue, 2);
    harness.emitCurrent();
    await flushPlayback();
    expect(harness.playedKeys).toEqual([]);
    expect(harness.ackedBatchIds).toEqual([]);

    await harness.orchestrator.resumeInterrupted();
    expect(harness.playedKeys).toEqual(['night', 'evil_reveal']);
    expect(harness.ackedBatchIds).toEqual([2]);
    expect(harness.orchestrator.needsResume).toBe(false);
    harness.orchestrator.dispose();
  });

  it('keeps recovery available when a replay fails, without acknowledging the batch', async () => {
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockRejectedValueOnce(new Error('autoplay blocked'))
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 4);
    harness.orchestrator.setNeedsResume(true);
    await expect(harness.orchestrator.resumeInterrupted()).rejects.toThrow('autoplay blocked');
    expect(harness.ackedBatchIds).toEqual([]);
    expect(harness.orchestrator.needsResume).toBe(true);
    await harness.orchestrator.resumeInterrupted();
    expect(harness.ackedBatchIds).toEqual([4]);
    expect(harness.orchestrator.needsResume).toBe(false);
    harness.orchestrator.dispose();
  });

  it('holds the re-entry guard across the replay: a snapshot republish mid-replay does not start a second playback', async () => {
    let finishClip = (): void => {
      throw new Error('clip has not started');
    };
    const gate = new Promise<void>((resolve) => {
      finishClip = resolve;
    });
    const playEffect = vi
      .fn<RoomAudioPlayerPort<TestEffect>['playEffect']>()
      .mockImplementationOnce(() => gate)
      .mockResolvedValue(undefined);
    const harness = createHarness(drainAckedBatch, { playEffect });
    harness.setQueue(firstQueue, 3);
    harness.orchestrator.setNeedsResume(true);
    const resumed = harness.orchestrator.resumeInterrupted();
    await flushPlayback();
    expect(harness.orchestrator.needsResume).toBe(false);

    // Same epoch, same batch, broadcast again while the replay is still playing.
    harness.emitCurrent();
    await flushPlayback();
    expect(playEffect).toHaveBeenCalledOnce();
    expect(harness.ackedBatchIds).toEqual([]);

    finishClip();
    await resumed;
    expect(harness.ackedBatchIds).toEqual([3]);
    expect(playEffect.mock.calls.map(([effect]) => effect.audioKey)).toEqual([
      'night',
      'evil_reveal',
    ]);

    harness.orchestrator.dispose();
  });

  it('after the resume ack, chains a strictly newer batch like reactive playback', async () => {
    const harness = createHarness(progressIntoSecondQueue);
    harness.setQueue(firstQueue, 1);
    harness.orchestrator.setNeedsResume(true);

    await harness.orchestrator.resumeInterrupted();

    expect(harness.ackedBatchIds).toEqual([1, 2]);
    expect(harness.playedKeys).toEqual(['night', 'evil_reveal', 'merlin_reveal']);

    harness.orchestrator.dispose();
  });

  it.each(['dispose', 'host-loss'] as const)(
    'does not acknowledge or continue playback after %s',
    async (interruption) => {
      let finishClip = (): void => {
        throw new Error('clip has not started');
      };
      const gate = new Promise<void>((resolve) => {
        finishClip = resolve;
      });
      const playEffect = vi.fn<RoomAudioPlayerPort<TestEffect>['playEffect']>(() => gate);
      const harness = createHarness(drainAckedBatch, { playEffect });
      harness.setQueue(firstQueue, 4);
      harness.orchestrator.setNeedsResume(true);
      const resumed = harness.orchestrator.resumeInterrupted();
      await flushPlayback();
      if (interruption === 'dispose') harness.orchestrator.dispose();
      else harness.setIsHost(false);
      finishClip();
      await resumed;
      expect(playEffect).toHaveBeenCalledOnce();
      expect(harness.ackedBatchIds).toEqual([]);
      harness.orchestrator.dispose();
    },
  );

  it('is a no-op when nothing was interrupted', async () => {
    const harness = createHarness(drainAckedBatch);
    await harness.orchestrator.resumeInterrupted();

    expect(harness.playedKeys).toEqual([]);
    expect(harness.ackedBatchIds).toEqual([]);
    harness.orchestrator.dispose();
  });
});

describe('RoomAudioOrchestrator dawn timing', () => {
  it('stops BGM immediately before the night_end effect and before no other effect', async () => {
    const harness = createHarness(progressIntoSecondQueue);
    harness.setQueue([{ audioKey: 'percival_reveal' }, { audioKey: NIGHT_END_AUDIO_KEY }], 1);

    harness.emitCurrent();
    await flushPlayback();

    // The trailing merlin_reveal is the chained second batch released by
    // the first ack; it must not trigger another BGM stop.
    expect(harness.timeline).toEqual([
      'play:percival_reveal',
      'stopBgm',
      `play:${NIGHT_END_AUDIO_KEY}`,
      'play:merlin_reveal',
    ]);

    harness.orchestrator.dispose();
  });
});
