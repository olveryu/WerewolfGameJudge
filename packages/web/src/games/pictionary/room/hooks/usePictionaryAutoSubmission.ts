/** Submit locked inputs and resume final PNG delivery during authoritative collection. */

import {
  createPictionaryCommand,
  getPictionaryTaskForSeat,
  getPictionaryUserSeat,
  isBotSeat,
  isValidPictionaryText,
  type PictionaryDrawingReservation,
  type PictionaryState,
  type PictionaryTask,
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
} from '@game-judge/game-engine/games/pictionary/public';
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import { useEffect, useEffectEvent, useState } from 'react';

import type { DrawingDraft } from '@/features/drawing/model/drawing';
import type { DrawingTaskInput } from '@/features/drawing/model/useSeatDrawingDraft';
import {
  isRoomGoneFailure,
  presentRoomGone,
  RoomGoneError,
} from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import { waitForPendingRelayTask, waitWhilePending } from '@/features/room/model/relayEditors';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import {
  claimFinalDrawing,
  type DrawingScope,
  DrawingStorageError,
  reconcileFinalDrawings,
} from '@/games/pictionary/services/finalDrawings';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import { uploadPictionaryReplay } from '@/games/pictionary/services/pictionaryReplayTransport';
import { renderPictionaryDrawing } from '@/games/pictionary/services/renderPictionaryDrawing';
import { ApiError } from '@/platform/http/ApiError';
import type { DispatchOutcome, ReadyLinkSnapshot } from '@/platform/realtime/types';
import { composeAbortSignals } from '@/utils/abortSignal';
import { handleError } from '@/utils/errorPipeline';
import { isAbortError, isNetworkError } from '@/utils/errorUtils';
import { roomScreenLog } from '@/utils/logger';

import { UPLOAD_RETRY_LADDER_MS } from '../uploadRetryLadder';

export type PictionarySubmissionStatus = 'idle' | 'submitting' | 'retrying' | 'waiting' | 'failed';

export type PictionaryTaskInput = DrawingTaskInput;

interface PictionaryAutoSubmission {
  readonly status: PictionarySubmissionStatus;
  readonly retry: () => void;
}

interface LocallyOwnedTask {
  readonly seat: number;
  readonly controlledSeat: number | null;
  readonly task: PictionaryTask;
}

/** The link epoch ended before the durable command was decided; the next epoch replays it. */
class PictionaryLinkCancelledError extends Error {}
class MissingFinalDrawingError extends Error {}

function isRetryableDeliveryError(error: unknown): boolean {
  return (
    isNetworkError(error) ||
    isAbortError(error) ||
    (error instanceof ApiError &&
      error.isHttp() &&
      (error.status === 408 || error.status === 429 || error.status >= 500))
  );
}

/** One caught value for several failures: the failure itself, or an `AggregateError` of them. */
function oneFailure(failures: readonly unknown[], message: string): unknown {
  return failures.length === 1 ? failures[0] : new AggregateError(failures, message);
}

/** Durable dispatch: committed success passes; cancellation aborts; rejection is terminal. */
function assertDurableSuccess(result: DispatchOutcome<PictionaryState>, label: string): void {
  if (result.kind === 'cancelled') throw new PictionaryLinkCancelledError(label);
  if (!isSuccessfulRoomCommand(result)) {
    if (isRoomGoneFailure(result)) throw new RoomGoneError(label);
    throw new Error(`${label} was rejected: ${getRoomCommandFailureReason(result)}`);
  }
}

function collectionKeyFor(state: PictionaryState): string | null {
  return state.phase === 'settling'
    ? `${state.roomCode}:${state.roundId}:${state.stepIndex}:${state.phaseRevision}`
    : null;
}

function getLocallyOwnedTasks(state: PictionaryState, userId: string): readonly LocallyOwnedTask[] {
  const userSeat = getPictionaryUserSeat(state, userId);
  const isHost = state.hostUserId === userId;
  return Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat).flatMap((seat) => {
    const isOwnSeat = seat === userSeat;
    const isControlledBot = isHost && isBotSeat(state.roster, seat);
    if (!isOwnSeat && !isControlledBot) return [];
    const task = getPictionaryTaskForSeat(state, seat);
    if (task === null) {
      throw new Error(`[FAIL-FAST] Locally owned Pictionary seat ${seat} has no active task`);
    }
    if (task.chain.entries.length > state.stepIndex) return [];
    return [{ seat, controlledSeat: isOwnSeat ? null : seat, task }];
  });
}

function findDrawingReservation(
  state: PictionaryState,
  seat: number,
): PictionaryDrawingReservation | null {
  return state.reservations.find((reservation) => reservation.authorSeat === seat) ?? null;
}

type TaskProgress =
  | { kind: 'obsolete' | 'recorded' }
  | { kind: 'pending'; state: PictionaryState }
  | { kind: 'reserved'; state: PictionaryState; reservation: PictionaryDrawingReservation };

function trackTask(
  initial: ReadyLinkSnapshot<PictionaryState>,
  owned: LocallyOwnedTask,
  session: PictionaryRoomSession,
) {
  const { state } = initial.room;
  if (state.roundId === null) throw new Error('Collection requires a round');
  const scope: DrawingScope = {
    roomId: initial.identity.room.roomId,
    userId: initial.identity.userId,
    roundId: state.roundId,
    stepIndex: state.stepIndex,
    chainId: owned.task.chain.id,
    seat: owned.seat,
    controlledSeat: owned.controlledSeat,
  };
  const read = (): TaskProgress => {
    const current = session.getSnapshot();
    if (
      current.phase !== 'ready' ||
      current.epoch !== initial.epoch ||
      current.identity.room.roomId !== scope.roomId ||
      current.identity.userId !== scope.userId ||
      current.room.state.roundId !== scope.roundId
    )
      return { kind: 'obsolete' };
    const latest = current.room.state;
    const entry = latest.chains.find((chain) => chain.id === scope.chainId)?.entries[
      scope.stepIndex
    ];
    if (entry?.authorSeat === scope.seat) return { kind: 'recorded' };
    if (
      collectionKeyFor(latest) !== collectionKeyFor(state) ||
      !getLocallyOwnedTasks(latest, scope.userId).some(
        (item) =>
          item.seat === scope.seat &&
          item.controlledSeat === scope.controlledSeat &&
          item.task.chain.id === scope.chainId,
      )
    )
      return { kind: 'obsolete' };
    const reservation = findDrawingReservation(latest, scope.seat);
    return reservation
      ? { kind: 'reserved', state: latest, reservation }
      : { kind: 'pending', state: latest };
  };
  return { owned, scope, read, pending: () => read().kind === 'pending' };
}

type CollectionTask = ReturnType<typeof trackTask>;

interface TaskFailure {
  readonly task: CollectionTask;
  readonly error: unknown;
}

async function submitTextInput(
  state: PictionaryState,
  ownedTask: LocallyOwnedTask,
  text: string,
  session: PictionaryRoomSession,
): Promise<void> {
  if (!isValidPictionaryText(text)) {
    throw new Error('Pictionary text cannot be submitted');
  }
  const result = await session.dispatch(
    createPictionaryCommand(state, { type: 'pictionary.text.submit', text }, ownedTask.seat),
    { controlledSeat: ownedTask.controlledSeat, label: '发送最终文字', durable: true },
  );
  assertDurableSuccess(result, 'Final Pictionary text');
}

async function reserveDrawing(
  progress: Extract<TaskProgress, { state: PictionaryState }>,
  task: CollectionTask,
  session: PictionaryRoomSession,
): Promise<PictionaryDrawingReservation> {
  if (progress.kind === 'reserved') return progress.reservation;
  const { owned: ownedTask } = task;
  const result = await session.dispatch(
    createPictionaryCommand(progress.state, { type: 'pictionary.drawing.reserve' }, ownedTask.seat),
    { controlledSeat: ownedTask.controlledSeat, label: '预留最终画作', durable: true },
  );
  if (result.kind === 'rejected' && result.reason === REASON_PICTIONARY_TASK_ALREADY_SUBMITTED) {
    const concurrent = task.read();
    if (concurrent.kind === 'reserved') return concurrent.reservation;
  }
  assertDurableSuccess(result, 'Final Pictionary drawing reservation');
  if (result.kind !== 'committed') throw new Error('unreachable');
  const reservation = findDrawingReservation(result.snapshot.state, ownedTask.seat);
  if (reservation === null) {
    throw new Error('[FAIL-FAST] Successful final drawing reservation is missing from snapshot');
  }
  return reservation;
}

async function submitDrawingInput(
  initial: ReadyLinkSnapshot<PictionaryState>,
  task: CollectionTask,
  drawing: DrawingDraft | undefined,
  session: PictionaryRoomSession,
  signal: AbortSignal,
  probeSignal: AbortSignal,
  source: string,
): Promise<void> {
  const { state, revision } = initial.room;
  const { scope, owned: ownedTask, read, pending } = task;
  const prepare = async (queue: AbortSignal) => {
    queue.throwIfAborted();
    if (!pending()) return null;
    const existing = await claimFinalDrawing(scope);
    if (existing) return existing;
    if (signal.aborted || !pending() || !drawing?.elements.length) return null;
    const png = await renderPictionaryDrawing(drawing.elements);
    if (signal.aborted || !pending()) return null;
    return claimFinalDrawing(scope, { png, revision, source });
  };
  // Serialize rendering with empty-page probes, but never hold a browser lock across network I/O.
  const preparationSignal = drawing?.elements.length ? signal : probeSignal;
  let delivery = await waitWhilePending(session, pending, preparationSignal, (queue) =>
    navigator.locks
      ? navigator.locks.request(`pictionary:${JSON.stringify(scope)}`, { signal: queue }, () =>
          prepare(queue),
        )
      : prepare(queue),
  );
  if (!delivery && !drawing?.elements.length && pending()) {
    const blank = await waitForPendingRelayTask(scope, session, pending, probeSignal);
    if (blank && !probeSignal.aborted && pending()) delivery = await claimFinalDrawing(scope);
  }
  // A read begun before the reservation may have missed the other page's committed PNG.
  if (!delivery && !signal.aborted && read().kind === 'reserved') {
    delivery = await claimFinalDrawing(scope);
  }
  const latest = read();
  if (signal.aborted || !('state' in latest)) return;
  if (!delivery) {
    if (latest.kind === 'reserved')
      throw new MissingFinalDrawingError('Reserved drawing has no local PNG');
    if (!probeSignal.aborted && !drawing?.elements.length)
      await submitEmpty(latest.state, ownedTask, session);
    return;
  }
  const reservation = await reserveDrawing(latest, task, session);
  if (signal.aborted || !('state' in read())) return;
  if (reservation.chainId !== scope.chainId) throw new Error('Drawing reservation chain mismatch');
  if (delivery.source === source && drawing) {
    try {
      await uploadPictionaryReplay(
        state.roomCode,
        reservation.submissionId,
        { version: 1, elements: drawing.elements },
        ownedTask.controlledSeat,
        signal,
      );
    } catch (error: unknown) {
      signal.throwIfAborted();
      roomScreenLog.warn(
        'Pictionary replay upload failed; submitting final PNG without replay',
        { entryId: reservation.entryId },
        error,
      );
    }
  }
  if (signal.aborted || !('state' in read())) return;
  const result = await pictionaryMediaTransport.uploadDrawing(
    state.roomCode,
    reservation.submissionId,
    delivery.png,
    ownedTask.controlledSeat,
    signal,
  );
  if (result.kind !== 'committed' || result.outcome.kind !== 'success') {
    throw new Error('Server rejected the final Pictionary drawing');
  }
  const committed = result.snapshot.state;
  const entry = committed.chains.find((chain) => chain.id === scope.chainId)?.entries[
    scope.stepIndex
  ];
  if (
    committed.roomCode !== state.roomCode ||
    committed.roundId !== scope.roundId ||
    entry?.kind !== 'drawing' ||
    entry.authorSeat !== scope.seat ||
    entry.id !== reservation.entryId
  ) {
    throw new Error('Final drawing receipt does not match the reserved entry');
  }
  await reconcileFinalDrawings(scope.roomId, scope.userId, result.snapshot);
}

async function submitEmpty(
  state: PictionaryState,
  ownedTask: LocallyOwnedTask,
  session: PictionaryRoomSession,
): Promise<void> {
  const result = await session.dispatch(
    createPictionaryCommand(state, { type: 'pictionary.task.empty.submit' }, ownedTask.seat),
    { controlledSeat: ownedTask.controlledSeat, label: '提交空白', durable: true },
  );
  assertDurableSuccess(result, 'Empty Pictionary task');
}

async function submitTaskInput(
  current: ReadyLinkSnapshot<PictionaryState>,
  task: CollectionTask,
  input: PictionaryTaskInput | undefined,
  session: PictionaryRoomSession,
  signal: AbortSignal,
  probeSignal: AbortSignal,
  source: string,
): Promise<void> {
  const { owned: ownedTask } = task;
  if (signal.aborted || !('state' in task.read())) return;
  if (ownedTask.task.expectedKind === 'drawing') {
    if (typeof input === 'string')
      throw new Error('Pictionary drawing task requires drawing input');
    return submitDrawingInput(current, task, input, session, signal, probeSignal, source);
  }
  if (input === undefined || input === '') {
    const ready = await waitForPendingRelayTask(task.scope, session, task.pending, probeSignal);
    const latest = task.read();
    if (ready && !probeSignal.aborted && latest.kind === 'pending')
      await submitEmpty(latest.state, ownedTask, session);
    return;
  }
  if (typeof input !== 'string') throw new Error('Pictionary text task requires text input');
  await submitTextInput(current.room.state, ownedTask, input, session);
}

/** Submits every locally owned task; all of them settle, and every failure is kept. */
async function submitAllInputs(
  current: ReadyLinkSnapshot<PictionaryState>,
  tasks: readonly CollectionTask[],
  session: PictionaryRoomSession,
  signal: AbortSignal,
  inputs: Pick<ReadonlyMap<number, PictionaryTaskInput>, 'get'>,
  source: string,
): Promise<TaskFailure[]> {
  // Drain every actual delivery, but a frozen sibling must not hide another seat's failure.
  const failed = new AbortController();
  const probes = composeAbortSignals([signal, failed.signal]);
  const results = await Promise.allSettled(
    tasks.map(async (task) => {
      try {
        await submitTaskInput(
          current,
          task,
          inputs.get(task.owned.seat),
          session,
          signal,
          probes.signal,
          source,
        );
      } catch (error) {
        if (task.read().kind === 'recorded') return;
        failed.abort();
        throw error;
      }
    }),
  ).finally(() => probes.dispose());
  return results.flatMap((result, index) => {
    if (result.status === 'fulfilled') return [];
    const error: unknown = result.reason;
    return [{ task: tasks[index]!, error }];
  });
}

/** Recover local collection with one in-flight attempt, backoff, and authoritative acknowledgements. */
export function usePictionaryAutoSubmission(
  state: PictionaryState,
  userId: string,
  session: PictionaryRoomSession,
  inputs: Pick<ReadonlyMap<number, PictionaryTaskInput>, 'get'>,
): PictionaryAutoSubmission {
  const [recordedStatus, setRecordedStatus] = useState<{
    readonly collectionKey: string;
    readonly status: PictionarySubmissionStatus;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [source] = useState(newRequestId);
  const collectionKey = collectionKeyFor(state);
  // A status belongs to the collection that recorded it; every other phase reads as idle.
  const status =
    collectionKey !== null && recordedStatus?.collectionKey === collectionKey
      ? recordedStatus.status
      : 'idle';
  const submitCurrentInputs = useEffectEvent(
    async (
      current: ReadyLinkSnapshot<PictionaryState>,
      tasks: readonly CollectionTask[],
      signal: AbortSignal,
    ) => {
      return submitAllInputs(current, tasks, session, signal, inputs, source);
    },
  );

  useEffect(() => {
    if (collectionKey === null) return;
    const setStatus = (next: PictionarySubmissionStatus) =>
      setRecordedStatus({ collectionKey, status: next });
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isSubmitting = false;
    let blocked: TaskFailure[] = [];
    let retryCount = 0;
    const initial = session.getSnapshot();
    if (
      initial.phase !== 'ready' ||
      initial.identity.userId !== userId ||
      collectionKeyFor(initial.room.state) !== collectionKey
    )
      return;
    const tasks = getLocallyOwnedTasks(initial.room.state, userId).map((owned) =>
      trackTask(initial, owned, session),
    );
    const recorded = () => tasks.every((task) => task.read().kind === 'recorded');
    const unresolved = ({ task }: TaskFailure) => task.read().kind !== 'recorded';
    const scheduleRetry = () => {
      setStatus('retrying');
      const delayMs =
        UPLOAD_RETRY_LADDER_MS[Math.min(retryCount, UPLOAD_RETRY_LADDER_MS.length - 1)]!;
      timer = setTimeout(() => {
        void run();
      }, delayMs);
      retryCount += 1;
    };
    const run = async (): Promise<void> => {
      if (controller.signal.aborted || isSubmitting) return;
      clearTimeout(timer);
      timer = undefined;
      const current = session.getSnapshot();
      if (recorded()) {
        setStatus('waiting');
        return;
      }
      if (blocked.length > 0) return;
      if (
        current.phase !== 'ready' ||
        current.status.kind !== 'live' ||
        current.pendingDurableCount > 0
      ) {
        setStatus('retrying');
        return;
      }
      if (
        current.epoch !== initial.epoch ||
        current.identity.room.roomId !== initial.identity.room.roomId ||
        current.identity.userId !== userId ||
        collectionKeyFor(current.room.state) !== collectionKey
      )
        return;
      isSubmitting = true;
      setStatus(retryCount === 0 ? 'submitting' : 'retrying');
      let resume = false;
      try {
        const failures = await submitCurrentInputs(
          current,
          tasks.filter((task) => 'state' in task.read()),
          controller.signal,
        );
        if (controller.signal.aborted) return;
        if (failures.length === 0 || recorded()) {
          setStatus('waiting');
          return;
        }
        const outstanding = failures.filter(unresolved);
        if (!outstanding.length) {
          // A late entry cleared the error after sibling probes were already cancelled.
          resume = true;
          return;
        }
        // A cancelled durable command is replayed by the next link epoch.
        const deliveryFailures = outstanding
          .map(({ error }) => error)
          .filter((failure) => !(failure instanceof PictionaryLinkCancelledError));
        if (deliveryFailures.length === 0) return;
        const terminalFailures = deliveryFailures.filter(
          (failure) => !isRetryableDeliveryError(failure),
        );
        if (terminalFailures.length === 0) {
          roomScreenLog.warn(
            'Pictionary submission pending; retry scheduled',
            {},
            oneFailure(deliveryFailures, 'Pictionary submissions are pending'),
          );
          scheduleRetry();
        } else {
          blocked = outstanding;
          setStatus('failed');
          if (terminalFailures.length !== deliveryFailures.length) {
            roomScreenLog.warn(
              'Pictionary batch also has retryable failures',
              {},
              oneFailure(
                deliveryFailures.filter(isRetryableDeliveryError),
                'Retryable Pictionary submissions',
              ),
            );
          }
          if (terminalFailures.some((failure) => failure instanceof RoomGoneError)) {
            roomScreenLog.warn(
              'Pictionary submission found the room gone',
              {},
              oneFailure(terminalFailures, 'Pictionary submissions were rejected'),
            );
            presentRoomGone('发送最终内容失败');
            return;
          }
          handleError(oneFailure(terminalFailures, 'Pictionary submissions were rejected'), {
            label: '发送最终内容',
            logger: roomScreenLog,
            alertMessage: terminalFailures.some((failure) => failure instanceof DrawingStorageError)
              ? '无法读写最终画作。请保持页面打开，检查浏览器存储权限和可用空间后重试。'
              : terminalFailures.some((failure) => failure instanceof MissingFinalDrawingError)
                ? '本机找不到已预留的画作。请回到原设备或页面重试；若原图已丢失，请联系房主中止本局。'
                : '内容发送失败，请重试。',
          });
        }
      } finally {
        isSubmitting = false;
        if (resume) void run();
      }
    };
    let previous = session.getSnapshot();
    const unsubscribe = session.subscribe(() => {
      const current = session.getSnapshot();
      const hasRecovered =
        current.status.kind === 'live' &&
        (previous.status.kind !== 'live' ||
          (previous.pendingDurableCount > 0 && current.pendingDurableCount === 0));
      previous = current;
      if (isSubmitting) return;
      if (blocked.length) {
        const remaining = blocked.filter(unresolved);
        if (remaining.some(({ error }) => !isRetryableDeliveryError(error))) return;
        blocked = [];
        if (remaining.length) scheduleRetry();
        else void run();
      } else if (hasRecovered || recorded()) void run();
    });
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
      unsubscribe();
    };
  }, [attempt, collectionKey, session, userId]);

  return { status, retry: () => setAttempt((current) => current + 1) };
}
