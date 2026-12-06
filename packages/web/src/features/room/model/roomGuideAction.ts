/**
 * The game's guide (玩法) as a room action. Every game declares it through this builder — key,
 * label, icon, lookup cell — and the room shell places it: before the round deals (the lobby) it
 * is a key of the action zone's lookup bar, guide cell; once the round has dealt it is the first
 * row of the menu's 手册 (docs/room-action-zone-design.md A8, 用户 2026-12-05 21:49). No game
 * decides where it stands.
 */

import { type RoomAction, viewActionState } from './RoomAction';
import { guideSlot } from './roomLookupSlot';

const GUIDE_LABEL = '玩法';

/** The id the guide carries in the zone and the menu, so it stands in exactly one of them. */
export const GUIDE_KEY_ID = 'manual:guide';

export function buildGuideAction(input: {
  readonly testID: string;
  readonly onPress: () => void;
}): RoomAction {
  return {
    key: 'guide',
    label: GUIDE_LABEL,
    category: 'resource',
    icon: 'book-outline',
    testID: input.testID,
    opensDialog: true,
    state: viewActionState(input.onPress),
    slot: guideSlot(GUIDE_LABEL),
  };
}
