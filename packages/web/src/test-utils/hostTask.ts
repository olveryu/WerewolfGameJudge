/** Resolve a host management model's task card body for assertions. */

import {
  resolveHostTaskView,
  type RoomHostTaskBody,
} from '@/features/room/model/resolveHostTaskView';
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
