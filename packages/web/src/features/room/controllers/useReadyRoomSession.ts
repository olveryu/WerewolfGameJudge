/**
 * useReadyRoomSession — the authenticated, ready room session every game
 * room hook starts from.
 *
 * Reads the auth user and the link snapshot and fails fast when either
 * is missing: a room screen is mounted only behind `RoomEntryBoundary`,
 * which guarantees a ready session, so a non-ready snapshot here is a
 * programming error, never a state to render around. Returns the
 * authoritative state and revision plus `submit`, the single-flight
 * command submission (`useRoomCommandSubmission`) bound to this
 * session's `dispatch`, and `acknowledge`, the durable channel for
 * per-user acknowledgements that no gesture lock may hold back.
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback } from 'react';

import { useAuthContext, type User } from '@/contexts/AuthContext';
import type { DispatchOutcome, RoomLink } from '@/platform/realtime/types';

import {
  type RoomCommandSubmission,
  type RoomCommandSubmitOptions,
  useRoomCommandSubmission,
} from './useRoomCommandSubmission';
import { useRoomLinkSnapshot } from './useRoomLinkSnapshot';

export interface ReadyRoomSession<TState extends BaseGameState<string>, TCommand extends object> {
  readonly user: User;
  readonly state: TState;
  readonly revision: number;
  /** The command that produced the current revision, for passive toasts. */
  readonly lastCommand: { readonly revision: number; readonly type: string } | null;
  readonly session: RoomLink<TState, TCommand>;
  /** True while a `submit` is in flight; a second `submit` meanwhile throws. */
  readonly isSubmitting: boolean;
  readonly pendingActionKey: string | null;
  /** Submit a command operation through this session's shared single-flight channel. */
  readonly submitOperation: RoomCommandSubmission<TState>['submit'];
  /**
   * Submit one public command through the shared single-flight lock:
   * a rejection shows the game's failure message, a transport error goes
   * through the error pipeline; resolves true only on a committed success.
   * `durable` persists the command locally and replays it across
   * connections until the server decides (night actions, audio acks).
   */
  readonly submit: (
    label: string,
    command: TCommand,
    options: ReadyRoomSubmitOptions,
  ) => Promise<boolean>;
  /**
   * Send a per-user acknowledgement (review completed): durable, outside the single-flight
   * gesture lock — like the audio ack — because nothing in the UI can or should hold it back.
   * Idempotent by intent (CommandOutbox) and in the engine (`alreadyCompleted`). Resolves with
   * the server decision, or `cancelled` when the link epoch ends first.
   */
  readonly acknowledge: RoomAcknowledge<TState, TCommand>;
}

export type RoomAcknowledge<TState extends BaseGameState<string>, TCommand extends object> = (
  label: string,
  command: TCommand,
) => Promise<DispatchOutcome<TState>>;

export interface ReadyRoomSubmitOptions extends RoomCommandSubmitOptions {
  readonly controlledSeat?: number | null;
  readonly durable?: boolean;
}

export function useReadyRoomSession<TState extends BaseGameState<string>, TCommand extends object>(
  session: RoomLink<TState, TCommand>,
  getFailureMessage: (result: DispatchOutcome<TState>) => string,
): ReadyRoomSession<TState, TCommand> {
  const { user } = useAuthContext();
  const snapshot = useRoomLinkSnapshot(session);
  const submission = useRoomCommandSubmission(getFailureMessage);
  const submit = useCallback(
    (label: string, command: TCommand, options: ReadyRoomSubmitOptions) => {
      const { controlledSeat = null, durable = false, ...presentation } = options;
      return submission.submit(
        label,
        () => session.dispatch(command, { controlledSeat, label, durable }),
        presentation,
      );
    },
    [session, submission],
  );
  const acknowledge = useCallback(
    (label: string, command: TCommand) =>
      session.dispatch(command, { controlledSeat: null, label, durable: true }),
    [session],
  );
  if (user === null) {
    throw new Error('[FAIL-FAST] Room session requires an authenticated user');
  }
  if (snapshot.phase !== 'ready') {
    throw new Error(`[FAIL-FAST] Room session is not ready: ${snapshot.phase}`);
  }
  return {
    user,
    state: snapshot.room.state,
    revision: snapshot.room.revision,
    lastCommand: snapshot.lastCommand,
    session,
    isSubmitting: submission.isSubmitting,
    pendingActionKey: submission.pendingActionKey,
    submitOperation: submission.submit,
    submit,
    acknowledge,
  };
}
