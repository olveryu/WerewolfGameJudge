/**
 * Resolve the host task card view from a host management model.
 *
 * The task references sheet actions by key; this is the one place those
 * references are looked up, so the card renders the sheet action's own
 * onPress, enabled state and disabled reason. Dangling references, a
 * task repeating a move or awaiting more than one, and more than one current step are
 * model construction errors and fail fast with an `InvariantError` scoped
 * to the room (`roomInvariantError`).
 */

import type { RoomHostAction, RoomKeyPress, RoomPlayerStanding } from './RoomAction';
import type { RoomHostManagementModel, RoomHostTaskStep } from './RoomHostManagement';
import { roomInvariantError, type RoomInvariantScope } from './roomInvariant';

export type RoomHostTaskBody =
  | {
      readonly kind: 'moves';
      /** In the task's declared order; each move is drawn by its own standing. */
      readonly moves: readonly {
        readonly action: RoomHostAction;
        readonly standing: RoomPlayerStanding;
      }[];
    }
  | {
      readonly kind: 'message';
      readonly text: string;
      readonly escape: RoomHostAction | null;
    };

export interface RoomHostTaskView {
  readonly steps:
    | readonly (RoomHostTaskStep & {
        /** The referenced action's press, drawn against the room's group; absent when not pressable. */
        readonly press?: RoomKeyPress;
        readonly testID?: string;
      })[]
    | null;
  readonly body: RoomHostTaskBody;
  readonly note: string | null;
}

function indexActions(
  model: RoomHostManagementModel,
  scope: RoomInvariantScope,
): Map<string, RoomHostAction> {
  const index = new Map<string, RoomHostAction>();
  for (const action of model.actions) {
    if (index.has(action.key)) {
      throw roomInvariantError(
        'Host management declares an action twice',
        scope,
        'host-action-duplicate',
        [action.key],
      );
    }
    index.set(action.key, action);
  }
  return index;
}

function requireAction(
  index: ReadonlyMap<string, RoomHostAction>,
  key: string,
  role: string,
  scope: RoomInvariantScope,
): RoomHostAction {
  const action = index.get(key);
  if (action === undefined) {
    throw roomInvariantError(
      'Host task references an action missing from the sheet',
      scope,
      `host-task-missing-${role}`,
      [key],
    );
  }
  return action;
}

export function resolveHostTaskView(
  model: RoomHostManagementModel,
  scope: RoomInvariantScope,
): RoomHostTaskView | null {
  if (model.hasPendingDecision === true && model.pendingActionKeys === undefined) {
    throw roomInvariantError(
      'Host pending decisions require explicit pending action keys',
      scope,
      'host-pending-keys-missing',
      [],
    );
  }
  if (
    model.pendingActionKeys !== undefined &&
    new Set(model.pendingActionKeys).size !== model.pendingActionKeys.length
  ) {
    throw roomInvariantError(
      'Host pending action keys must be unique',
      scope,
      'host-pending-keys-duplicate',
      model.pendingActionKeys,
    );
  }
  const index = model.pendingActionKeys === undefined ? null : indexActions(model, scope);
  for (const key of model.pendingActionKeys ?? []) {
    if (index !== null) requireAction(index, key, 'pending', scope);
  }
  const task = model.task;
  if (task === null) return null;
  const actionIndex = index ?? indexActions(model, scope);

  const steps =
    task.steps === undefined
      ? null
      : task.steps.map((step) => {
          if (step.actionKey === undefined) return step;
          const action = requireAction(actionIndex, step.actionKey, 'step', scope);
          return action.press.kind !== 'blocked' && step.state !== 'upcoming'
            ? {
                ...step,
                press: action.press,
                ...(action.testID === undefined ? {} : { testID: action.testID }),
              }
            : step;
        });
  if (steps !== null && steps.filter((step) => step.state === 'current').length > 1) {
    throw roomInvariantError(
      'Host task declares more than one current step',
      scope,
      'host-task-current-steps',
      steps.filter((step) => step.state === 'current').map((step) => step.key),
    );
  }

  const note = task.note ?? null;

  switch (task.kind) {
    case 'moves': {
      const keys = task.moves.map((move) => move.actionKey);
      if (new Set(keys).size !== keys.length) {
        throw roomInvariantError(
          'Host task repeats a move',
          scope,
          'host-moves-duplicate-key',
          keys,
        );
      }
      const awaited = task.moves.filter((move) => move.standing === 'awaited');
      if (awaited.length > 1) {
        throw roomInvariantError(
          'Host task awaits more than one move',
          scope,
          'host-moves-awaited',
          awaited.map((move) => move.actionKey),
        );
      }
      return {
        steps,
        note,
        body: {
          kind: 'moves',
          moves: task.moves.map((move) => ({
            action: requireAction(actionIndex, move.actionKey, 'move', scope),
            standing: move.standing,
          })),
        },
      };
    }
    case 'message':
      return {
        steps,
        note,
        body: {
          kind: 'message',
          text: task.text,
          escape:
            task.escapeActionKey === undefined
              ? null
              : requireAction(actionIndex, task.escapeActionKey, 'escape', scope),
        },
      };
  }
}
