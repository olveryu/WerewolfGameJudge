/**
 * The room's command submission: its single-flight lock, the room's key group, and failure
 * presentation for room operation results.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useMemo } from 'react';

import { type KeyGroup, keyGroupOf, useKeyGroupOwner } from '@/components/keyGroup';
import {
  isRoomGoneFailure,
  presentRoomCommandFailure,
} from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { DispatchOutcome } from '@/platform/realtime/types';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { RoomOperationConflictError } from './roomOperationConflict';

/**
 * Where a committed domain rejection is presented: by this submission
 * (`toast`, the default), or by the game from the rejection the engine
 * committed into state (`state`), so it shows once.
 */
export type DomainRejectionPresentation = 'toast' | 'state';

/**
 * How a transport failure (thrown error, `undelivered`, `unavailable`) is
 * presented. Both show it as an error toast (`presentRoomCommandFailure`);
 * a rule rejection from the server is a notice toast there instead.
 * `toastAndRethrow` is for a submit issued from an open question (the action
 * zone's confirmation or notice, a dialog's button): the promise also rejects,
 * which tells the asker to keep the question open and let the user retry.
 * Decisions (rejections) are never rethrown: the request was answered, so the
 * question closes.
 *
 * A room the server no longer has (`no_state`) is the one failure shown as an
 * alert, whose only key leaves for Home, whatever the presentation asked.
 */
export type TransportFailurePresentation = 'toast' | 'toastAndRethrow';

export interface RoomCommandSubmitOptions {
  /**
   * Key of the hand action that owns this submission's busy state, or null
   * when a dialog or the stage presents its own progress (seat-selection
   * confirmations, identity dialogs, stage tasks). Every call site declares it.
   */
  readonly actionKey: string | null;
  /** Return true when the caller presented this decision inline. Transport failures never enter here. */
  readonly onRejection?: (reason: string, message: string) => boolean;
  readonly domainRejection?: DomainRejectionPresentation;
  readonly transportFailure?: TransportFailurePresentation;
}

/** A transport failure rethrown to an open dialog so it stays up for retry (already presented). */
class RoomCommandUndeliveredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RoomCommandUndeliveredError';
  }
}

export interface RoomCommandSubmission<TState extends BaseGameState<string>> {
  /**
   * The room's key group (keyGroup.tsx): one command in flight at a time, whichever key, dialog or
   * stage task submitted it. While one runs, the key whose `actionKey` it is shows busy and every
   * other room submit key is held; a command with no action key holds them all.
   */
  readonly commands: KeyGroup;
  readonly submit: (
    label: string,
    operation: () => Promise<DispatchOutcome<TState>>,
    options: RoomCommandSubmitOptions,
  ) => Promise<boolean>;
}

export function useRoomCommandSubmission<TState extends BaseGameState<string>>(
  getFailureMessage: (result: DispatchOutcome<TState>) => string,
): RoomCommandSubmission<TState> {
  const owner = useKeyGroupOwner(false);
  const { flight, running, run } = owner;

  const present = useCallback(
    async (
      label: string,
      submission: Promise<DispatchOutcome<TState>>,
      options: RoomCommandSubmitOptions,
    ): Promise<boolean> => {
      const settled = await submission.then(
        (result) => ({ kind: 'result', result }) as const,
        (error: unknown) => ({ kind: 'error', error }) as const,
      );
      const rethrow = options.transportFailure === 'toastAndRethrow';
      if (settled.kind === 'error') {
        handleError(settled.error, {
          label,
          logger: roomScreenLog,
          alertMessage: `${label}失败，请稍后重试`,
        });
        if (rethrow) throw settled.error;
        return false;
      }

      const result = settled.result;
      if (isSuccessfulRoomCommand(result)) return true;
      const reason = getRoomCommandFailureReason(result);
      const message = getFailureMessage(result);
      const title = `${label}失败`;
      if (result.kind === 'undelivered' || result.kind === 'unavailable') {
        roomScreenLog.warn('room operation not delivered', { label, reason });
        presentRoomCommandFailure(title, result, message);
        if (rethrow) throw new RoomCommandUndeliveredError(reason);
        return false;
      }
      roomScreenLog.warn('room operation rejected', { label, reason });
      if (isRoomGoneFailure(result)) {
        presentRoomCommandFailure(title, result, message);
        return false;
      }
      if (options.onRejection?.(reason, message) === true) return false;
      const isDomainRejection =
        result.kind === 'committed' && result.outcome.kind === 'domainRejected';
      if (!(isDomainRejection && options.domainRejection === 'state')) {
        presentRoomCommandFailure(title, result, message);
      }
      return false;
    },
    [getFailureMessage],
  );

  const submit = useCallback(
    (
      label: string,
      operation: () => Promise<DispatchOutcome<TState>>,
      options: RoomCommandSubmitOptions,
    ): Promise<boolean> => {
      const inFlight = running();
      if (inFlight !== null) {
        throw new RoomOperationConflictError(label, {
          label: inFlight.label,
          actionKey: inFlight.key,
        });
      }
      const settled = present(label, operation(), options);
      // The room is held until the settlement only; its outcome (or rethrow) goes to the caller.
      run({ key: options.actionKey, label }, settled.then(ignoreSettlement, ignoreSettlement));
      return settled;
    },
    [present, running, run],
  );

  const commands = useMemo<KeyGroup>(
    () =>
      keyGroupOf({
        scope: '房间',
        flight,
        running,
        // The room's contract: a room key's action calls `submit` above synchronously (before its
        // first await), and `submit` holds the room with the command's own label and action key.
        // The started work therefore needs nothing more from the group; an action that awaited
        // before submitting would leave the room free in between.
        start: () => undefined,
      }),
    [flight, running],
  );
  return useMemo(() => ({ commands, submit }), [commands, submit]);
}

function ignoreSettlement(): void {}
