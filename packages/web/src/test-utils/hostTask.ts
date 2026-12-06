/** Resolve a host management model's task card body for assertions. */

import {
  resolveHostTaskView,
  type RoomHostTaskBody,
} from '@/features/room/model/resolveHostTaskView';
import type { RoomHostAction } from '@/features/room/model/RoomAction';
import type { RoomHostManagementModel } from '@/features/room/model/RoomHostManagement';
import type { RoomInvariantScope } from '@/features/room/model/roomInvariant';

/** The room scope a test hands to model resolvers that report broken invariants. */
export const TEST_ROOM_SCOPE: RoomInvariantScope = {
  gameType: 'werewolf',
  phase: 'test',
  step: null,
};

export function hostTaskBody(model: RoomHostManagementModel | null): RoomHostTaskBody | null {
  if (model === null) return null;
  return resolveHostTaskView(model, TEST_ROOM_SCOPE)?.body ?? null;
}

/** A moves body's actions in declaration order. */
export function hostMoveActions(
  body: Extract<RoomHostTaskBody, { readonly kind: 'moves' }>,
): readonly RoomHostAction[] {
  return body.moves.map((move) => move.action);
}

/** The task's one move, for a task that is exactly one move (`hostActionTask`); null for no task. */
export function hostTaskAction(model: RoomHostManagementModel | null): RoomHostAction | null {
  const body = hostTaskBody(model);
  if (body === null) return null;
  const [move] = body.kind === 'moves' && body.moves.length === 1 ? body.moves : [];
  if (move === undefined) throw new Error(`Expected a one-move host task, got ${body.kind}`);
  return move.action;
}
