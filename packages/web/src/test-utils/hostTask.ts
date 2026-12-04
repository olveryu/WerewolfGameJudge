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

/** A choice body's keys in drawing order: the filled key, then the others. */
export function hostChoiceActions(
  body: Extract<RoomHostTaskBody, { readonly kind: 'choice' }>,
): readonly RoomHostAction[] {
  return [body.primary, ...body.secondaries];
}
