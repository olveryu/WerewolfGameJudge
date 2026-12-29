import type { RolePortraitImage } from '@/components/RolePortrait';

import type { BoardInfoSection } from '../model/BoardInfoSection';
import type { RoomGameSetting } from '../model/RoomGameSetting';
import type { ReviewBlock } from './types';

/** Games with no hidden roles publish only their starting settings. */
export function reviewSettings(
  settings: readonly RoomGameSetting[],
): Extract<ReviewBlock, { kind: 'configuration' }> {
  return { kind: 'configuration', sections: [], portraits: {}, settings };
}

/** Resolve public starting art now so the export cache and reader share immutable facts. */
export function reviewConfiguration<Id extends string>(
  sections: readonly BoardInfoSection<Id>[],
  getPortrait: (id: Id) => RolePortraitImage,
  settings: readonly RoomGameSetting[],
): Extract<ReviewBlock, { kind: 'configuration' }> {
  const portraits = Object.fromEntries(
    sections.flatMap(({ items }) => items.map(({ roleId }) => [roleId, getPortrait(roleId)])),
  );
  return { kind: 'configuration', sections, portraits, settings };
}
