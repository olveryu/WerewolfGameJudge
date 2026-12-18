/** Parallel text and immutable PNG delivery. A reservation is not an album entry. */
import {
  createPictionaryCommand,
  getPictionaryTaskForSeat,
  getPictionaryUserSeat,
  isBotSeat,
  isValidPictionaryText,
  type PictionaryDrawingReservation,
  type PictionaryState,
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
} from '@game-judge/game-engine/games/pictionary/public';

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
  type SuccessfulDispatchOutcome,
} from '@/features/room/link/roomCommandResult';
import {
  type RelayCollection,
  type RelayDelivery,
  RelayLinkCancelledError,
  type RelaySeat,
} from '@/features/room/model/relayCollection';
import { waitForPendingRelayTask, waitWhilePending } from '@/features/room/model/relayEditors';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import {
  claimFinalDrawing,
  DrawingStorageError,
  reconcileFinalDrawings,
} from '@/games/pictionary/services/finalDrawings';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import { uploadPictionaryReplay } from '@/games/pictionary/services/pictionaryReplayTransport';
import { renderPictionaryDrawing } from '@/games/pictionary/services/renderPictionaryDrawing';
import { ApiError } from '@/platform/http/ApiError';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { handleError } from '@/utils/errorPipeline';
import { isAbortError, isNetworkError } from '@/utils/errorUtils';
import { roomScreenLog } from '@/utils/logger';

import { UPLOAD_RETRY_LADDER_MS } from './uploadRetryLadder';

class MissingFinalDrawingError extends Error {}

function oneFailure(failures: readonly unknown[], message: string): unknown {
  return failures.length === 1 ? failures[0] : new AggregateError(failures, message);
}

function report(terminal: readonly unknown[], retryable: readonly unknown[]) {
  if (!terminal.length) {
    roomScreenLog.warn(
      'Pictionary submission pending; retry scheduled',
      {},
      oneFailure(retryable, 'Pictionary submissions are pending'),
    );
    return;
  }
  if (retryable.length) {
    roomScreenLog.warn(
      'Pictionary batch also has retryable failures',
      {},
      oneFailure(retryable, 'Retryable Pictionary submissions'),
    );
  }
  const error = oneFailure(terminal, 'Pictionary submissions were rejected');
  if (terminal.some((failure) => failure instanceof RoomGoneError)) {
    roomScreenLog.warn('Pictionary submission found the room gone', {}, error);
    presentRoomGone('发送最终内容失败');
    return;
  }
  handleError(error, {
    label: '发送最终内容',
    logger: roomScreenLog,
    alertMessage: terminal.some((failure) => failure instanceof DrawingStorageError)
      ? '无法读写最终画作。请保持页面打开，检查浏览器存储权限和可用空间后重试。'
      : terminal.some((failure) => failure instanceof MissingFinalDrawingError)
        ? '本机找不到已预留的画作。请回到原设备或页面重试；若原图已丢失，请联系房主中止本局。'
        : '内容发送失败，请重试。',
  });
}

function assertDurableSuccess(
  result: DispatchOutcome<PictionaryState>,
  label: string,
): asserts result is SuccessfulDispatchOutcome<PictionaryState> {
  if (result.kind === 'cancelled') throw new RelayLinkCancelledError(label);
  if (!isSuccessfulRoomCommand(result)) {
    if (isRoomGoneFailure(result)) throw new RoomGoneError(label);
    throw new Error(`${label} was rejected: ${getRoomCommandFailureReason(result)}`);
  }
}

export function selectPictionarySeats(
  state: PictionaryState,
  userId: string,
): readonly RelaySeat[] {
  const userSeat = getPictionaryUserSeat(state, userId);
  const isHost = state.hostUserId === userId;
  return Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat).flatMap((seat) => {
    const isOwnSeat = seat === userSeat;
    if (!isOwnSeat && !(isHost && isBotSeat(state.roster, seat))) return [];
    const task = getPictionaryTaskForSeat(state, seat);
    if (!task)
      throw new Error(`[FAIL-FAST] Locally owned Pictionary seat ${seat} has no active task`);
    return [{ seat, controlledSeat: isOwnSeat ? null : seat, chainId: task.chain.id }];
  });
}

function findDrawingReservation(state: PictionaryState, seat: number) {
  return state.reservations.find((reservation) => reservation.authorSeat === seat);
}

async function reserveDrawing(
  state: PictionaryState,
  { scope, current }: RelayDelivery<PictionaryState>,
  session: PictionaryRoomSession,
): Promise<PictionaryDrawingReservation> {
  const existing = findDrawingReservation(state, scope.seat);
  if (existing) return existing;
  const result = await session.dispatch(
    createPictionaryCommand(state, { type: 'pictionary.drawing.reserve' }, scope.seat),
    { controlledSeat: scope.controlledSeat, label: '预留最终画作', durable: true },
  );
  if (result.kind === 'rejected' && result.reason === REASON_PICTIONARY_TASK_ALREADY_SUBMITTED) {
    const latest = current();
    const concurrent = latest && findDrawingReservation(latest.room.state, scope.seat);
    if (concurrent) return concurrent;
  }
  assertDurableSuccess(result, 'Final Pictionary drawing reservation');
  const reservation = findDrawingReservation(result.snapshot.state, scope.seat);
  if (!reservation)
    throw new Error('[FAIL-FAST] Successful final drawing reservation is missing from snapshot');
  return reservation;
}

async function submitEmpty(
  state: PictionaryState,
  scope: RelaySeat,
  session: PictionaryRoomSession,
) {
  const result = await session.dispatch(
    createPictionaryCommand(state, { type: 'pictionary.task.empty.submit' }, scope.seat),
    { controlledSeat: scope.controlledSeat, label: '提交空白', durable: true },
  );
  assertDurableSuccess(result, 'Empty Pictionary task');
}

async function submitDrawingInput(
  task: RelayDelivery<PictionaryState>,
  drawing: DrawingDraft | undefined,
  session: PictionaryRoomSession,
  source: string,
) {
  const { scope, signal, probeSignal, current } = task;
  const pending = () => {
    const link = current();
    return link !== null && !findDrawingReservation(link.room.state, scope.seat);
  };
  const prepare = async (queue: AbortSignal) => {
    queue.throwIfAborted();
    const initial = current();
    if (!initial || !pending()) return null;
    const existing = await claimFinalDrawing(scope);
    if (existing) return existing;
    if (!pending() || !drawing?.elements.length) return null;
    const png = await renderPictionaryDrawing(drawing.elements);
    if (!pending()) return null;
    return claimFinalDrawing(scope, { png, revision: initial.room.revision, source });
  };
  // Serialize rendering with empty-page probes, but never hold a browser lock across network I/O.
  let delivery = await waitWhilePending(task, pending, probeSignal, (queue) =>
    navigator.locks
      ? navigator.locks.request(`pictionary:${JSON.stringify(scope)}`, { signal: queue }, () =>
          prepare(queue),
        )
      : prepare(queue),
  );
  if (!delivery && !drawing?.elements.length && pending()) {
    const blank = await waitForPendingRelayTask(scope, task, pending, probeSignal);
    if (blank && !probeSignal.aborted && pending()) delivery = await claimFinalDrawing(scope);
  }
  // A read begun before the reservation may have missed the other page's committed PNG.
  const afterProbe = current();
  if (!delivery && afterProbe && findDrawingReservation(afterProbe.room.state, scope.seat))
    delivery = await claimFinalDrawing(scope);
  const latest = current();
  if (!latest) return;
  const { state } = latest.room;
  if (!delivery) {
    if (findDrawingReservation(state, scope.seat))
      throw new MissingFinalDrawingError('Reserved drawing has no local PNG');
    if (!probeSignal.aborted && !drawing?.elements.length) await submitEmpty(state, scope, session);
    return;
  }
  const reservation = await reserveDrawing(state, task, session);
  if (!current()) return;
  if (reservation.chainId !== scope.chainId) throw new Error('Drawing reservation chain mismatch');
  if (delivery.source === source && drawing) {
    try {
      await uploadPictionaryReplay(
        state.roomCode,
        reservation.submissionId,
        { version: 1, elements: drawing.elements },
        scope.controlledSeat,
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
  if (!current()) return;
  const result = await pictionaryMediaTransport.uploadDrawing(
    state.roomCode,
    reservation.submissionId,
    delivery.png,
    scope.controlledSeat,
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
  )
    throw new Error('Final drawing receipt does not match the reserved entry');
  // Cleanup spans the whole owner's snapshot, including other concurrent uploads.
  const latestReservations = current()?.room.state.reservations ?? state.reservations;
  for (const reserved of latestReservations) {
    const sibling = committed.chains.find((chain) => chain.id === reserved.chainId)?.entries[
      scope.stepIndex
    ];
    if (
      sibling &&
      (sibling.kind !== 'drawing' ||
        sibling.authorSeat !== reserved.authorSeat ||
        sibling.id !== reserved.entryId)
    )
      throw new Error('Final drawing receipt conflicts with a reserved entry');
  }
  if (task.confirm(committed))
    await reconcileFinalDrawings(scope.roomId, scope.userId, result.snapshot);
}

export function pictionaryCollection(
  session: PictionaryRoomSession,
  inputs: Pick<ReadonlyMap<number, DrawingTaskInput>, 'get'>,
  source: string,
): RelayCollection<PictionaryState> {
  return {
    select: selectPictionarySeats,
    report,
    retry: {
      isRetryable: (error) =>
        isNetworkError(error) ||
        isAbortError(error) ||
        (error instanceof ApiError &&
          error.isHttp() &&
          (error.status === 408 || error.status === 429 || error.status >= 500)),
      delay: (attempt) =>
        UPLOAD_RETRY_LADDER_MS[Math.min(attempt, UPLOAD_RETRY_LADDER_MS.length - 1)]!,
    },
    async schedule(seats, submit) {
      // Each submission resolves after the coordinator has attributed any failure to its seat.
      await Promise.all(seats.map(submit));
    },
    async deliver(task) {
      const { scope, current, probeSignal } = task;
      const link = current();
      if (!link) return;
      const { state } = link.room;
      const input = inputs.get(scope.seat);
      const active = getPictionaryTaskForSeat(state, scope.seat);
      if (!active) throw new Error('Pictionary active task missing');
      if (active.expectedKind === 'drawing') {
        if (typeof input === 'string')
          throw new Error('Pictionary drawing task requires drawing input');
        return submitDrawingInput(task, input, session, source);
      }
      if (input === undefined || input === '') {
        const ready = await waitForPendingRelayTask(
          scope,
          task,
          () => current() !== null,
          probeSignal,
        );
        const latest = current();
        if (ready && !probeSignal.aborted && latest)
          await submitEmpty(latest.room.state, scope, session);
        return;
      }
      if (typeof input !== 'string') throw new Error('Pictionary text task requires text input');
      if (!isValidPictionaryText(input)) throw new Error('Pictionary text cannot be submitted');
      const result = await session.dispatch(
        createPictionaryCommand(state, { type: 'pictionary.text.submit', text: input }, scope.seat),
        { controlledSeat: scope.controlledSeat, label: '发送最终文字', durable: true },
      );
      assertDurableSuccess(result, 'Final Pictionary text');
    },
  };
}
