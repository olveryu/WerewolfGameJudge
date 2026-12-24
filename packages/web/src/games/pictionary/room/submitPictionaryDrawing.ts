import {
  createPictionaryCommand,
  type PictionaryPublicCommand,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';

import type { DrawingDraft } from '@/features/drawing/model/drawing';
import type { ReadyRoomStep } from '@/features/room/controllers/useReadyRoomSession';
import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { PictionaryRoomSession } from '@/games/pictionary/model/PictionaryRoomSession';
import { pictionaryMediaTransport } from '@/games/pictionary/services/pictionaryMediaTransport';
import { uploadPictionaryReplay } from '@/games/pictionary/services/pictionaryReplayTransport';
import { renderPictionaryDrawing } from '@/games/pictionary/services/renderPictionaryDrawing';
import { roomScreenLog } from '@/utils/logger';

import { getPictionaryRoomCommandFailureMessage } from './pictionaryRoomCommandFailureMessage';

/** A reservation alone never counts as a submission. The PNG receipt confirms the entry. */
export async function submitPictionaryDrawing(
  step: ReadyRoomStep<PictionaryPublicCommand, PictionaryState>,
  session: PictionaryRoomSession,
  state: PictionaryState,
  seat: number,
  controlledSeat: number | null,
  drawing: DrawingDraft,
): Promise<boolean> {
  let reservation: PictionaryState['reservations'][number] | undefined;
  const reserved = await step(
    '预留画作',
    createPictionaryCommand(state, { type: 'pictionary.drawing.reserve' }, seat),
    {
      controlledSeat,
      onCommitted: (receipt) => {
        if (receipt.roundId !== state.roundId || receipt.stepIndex !== state.stepIndex)
          throw new Error('Pictionary drawing reservation receipt belongs to a different task');
        reservation = receipt.reservations.find((item) => item.authorSeat === seat);
      },
    },
  );
  if (!reserved) return false;
  if (!reservation) throw new Error('Pictionary drawing reservation missing from receipt');
  const { submissionId, entryId, chainId } = reservation;
  const stillReserved = () => {
    const current = session.getSnapshot().room?.state;
    return (
      current?.phase === 'answering' &&
      current.roundId === state.roundId &&
      current.stepIndex === state.stepIndex &&
      current.reservations.some(
        (item) =>
          item.authorSeat === seat &&
          item.submissionId === submissionId &&
          item.entryId === entryId &&
          item.chainId === chainId,
      )
    );
  };
  if (!stillReserved()) return false;
  const png = await renderPictionaryDrawing(drawing.elements);
  if (!stillReserved()) return false;
  const { signal } = new AbortController();
  try {
    await uploadPictionaryReplay(
      state.roomCode,
      submissionId,
      { version: 1, elements: drawing.elements },
      controlledSeat,
      signal,
    );
  } catch (error: unknown) {
    roomScreenLog.warn(
      'Pictionary replay upload failed; submitting PNG without replay',
      { entryId },
      error,
    );
  }
  if (!stillReserved()) return false;
  const result = await pictionaryMediaTransport.uploadDrawing(
    state.roomCode,
    submissionId,
    png,
    controlledSeat,
    signal,
  );
  if (!isSuccessfulRoomCommand(result)) {
    roomScreenLog.warn('Pictionary drawing upload rejected', {
      entryId,
      seat,
      commandId: result.commandId,
      reason: getRoomCommandFailureReason(result),
    });
    presentRoomCommandFailure(
      '提交画作失败',
      result,
      getPictionaryRoomCommandFailureMessage(result),
    );
    return false;
  }
  const committed = result.snapshot.state;
  const entry = committed.chains.find((chain) => chain.id === chainId)?.entries[state.stepIndex];
  if (
    committed.roundId !== state.roundId ||
    entry?.kind !== 'drawing' ||
    entry.authorSeat !== seat ||
    entry.id !== entryId
  )
    throw new Error('Drawing receipt does not match the reserved entry');
  return true;
}
