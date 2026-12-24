/**
 * useReadyRoomSession — the authenticated, ready room session every game
 * room hook starts from.
 *
 * Reads the auth user and the link snapshot and fails fast when either
 * is missing: a room screen is mounted only behind `RoomEntryBoundary`,
 * which guarantees a ready session, so a non-ready snapshot here is a
 * programming error, never a state to render around. Returns the
 * authoritative state and revision plus the single-flight command
 * submission (`useRoomCommandSubmission`) bound to this session's
 * `dispatch`: `submit` (one command) and `submitSequence` (one key's
 * multi-step submission, one command per step).
 */

import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { useCallback, useRef } from 'react';

import type { KeyGroup } from '@/components/keyGroup';
import { useAuthContext, type User } from '@/contexts/AuthContext';
import type { DispatchOutcome, RoomLink } from '@/platform/realtime/types';

import {
  type RoomCommandStepOptions,
  type RoomCommandSubmission,
  type RoomCommandSubmitOptions,
  useRoomCommandSubmission,
} from './useRoomCommandSubmission';
import { useRoomLinkSnapshot } from './useRoomLinkSnapshot';

export interface ReadyRoomSession<TState extends BaseGameState<string>, TCommand extends object> {
  /** Local correlation only; this is neither a command field nor a decision credential. */
  readonly bindTask: (id: string | undefined) => void;
  readonly user: User;
  readonly state: TState;
  readonly revision: number;
  /** The command that produced the current revision, for passive toasts. */
  readonly lastCommand: { readonly revision: number; readonly type: string } | null;
  readonly session: RoomLink<TState, TCommand>;
  /**
   * The room's key group (`RoomShell` provides it to the room's submit keys): one `submit`, or one
   * `submitSequence` as a whole, in flight at a time; a second submission meanwhile throws.
   */
  readonly commands: KeyGroup;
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
   * A key's multi-step submission (a command, then local work such as rendering and an upload): the
   * room's key group stays held under `label` and `options.actionKey` until `work` settles. Call it
   * synchronously from the key's action, before any await. `work` returns false as soon as a step
   * returns false; anything it throws is logged and shown once as `${label}失败，请重试`.
   * See `RoomCommandSubmission.submitSequence`.
   */
  readonly submitSequence: (
    label: string,
    options: { readonly actionKey: string | null },
    work: (step: ReadyRoomStep<TCommand>) => Promise<boolean>,
  ) => Promise<boolean>;
}

export interface ReadyRoomSubmitOptions extends RoomCommandSubmitOptions {
  readonly controlledSeat?: number | null;
  readonly durable?: boolean;
}

/** Options of one command step inside `submitSequence`: the room presentation of a step plus the dispatch options. */
export interface ReadyRoomStepOptions extends RoomCommandStepOptions {
  readonly controlledSeat?: number | null;
  readonly durable?: boolean;
}

/** Sends one public command of a `submitSequence`; resolves true only on a committed success, never rejects. */
export type ReadyRoomStep<TCommand extends object> = (
  label: string,
  command: TCommand,
  options: ReadyRoomStepOptions,
) => Promise<boolean>;

export function useReadyRoomSession<TState extends BaseGameState<string>, TCommand extends object>(
  session: RoomLink<TState, TCommand>,
  getFailureMessage: (result: DispatchOutcome<TState>) => string,
): ReadyRoomSession<TState, TCommand> {
  const { user } = useAuthContext();
  const snapshot = useRoomLinkSnapshot(session);
  const submission = useRoomCommandSubmission(getFailureMessage);
  const task = useRef<string | undefined>(undefined);
  const bindTask = useCallback((id: string | undefined) => {
    task.current = id;
  }, []);
  const submit = useCallback(
    (label: string, command: TCommand, options: ReadyRoomSubmitOptions) => {
      const { controlledSeat = null, durable = false, ...presentation } = options;
      return submission.submit(
        label,
        () => session.dispatch(command, { controlledSeat, label, durable, taskId: task.current }),
        presentation,
      );
    },
    [session, submission],
  );
  const submitSequence = useCallback(
    (
      label: string,
      options: { readonly actionKey: string | null },
      work: (step: ReadyRoomStep<TCommand>) => Promise<boolean>,
    ) => {
      const taskId = task.current;
      return submission.submitSequence(label, options, (step) =>
        work((stepLabel, command, stepOptions) => {
          const { controlledSeat = null, durable = false, ...presentation } = stepOptions;
          return step(
            stepLabel,
            () => session.dispatch(command, { controlledSeat, label: stepLabel, durable, taskId }),
            presentation,
          );
        }),
      );
    },
    [session, submission],
  );
  if (user === null) {
    throw new Error('[FAIL-FAST] Room session requires an authenticated user');
  }
  if (snapshot.phase !== 'ready') {
    throw new Error(`[FAIL-FAST] Room session is not ready: ${snapshot.phase}`);
  }
  return {
    bindTask,
    user,
    state: snapshot.room.state,
    revision: snapshot.room.revision,
    lastCommand: snapshot.lastCommand,
    session,
    commands: submission.commands,
    submitOperation: submission.submit,
    submit,
    submitSequence,
  };
}
