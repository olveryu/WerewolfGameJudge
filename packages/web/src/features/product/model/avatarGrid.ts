/** The appearance page's avatar grid in display order: unlocked first, then highest rarity. */
import { AVATAR_IDS, getItemRarity } from '@game-judge/game-engine/product/rewards';

import { compareUnlockedThenRarity } from '@/config/rarityVisual';

export type AvatarCellItem =
  | { readonly key: string; readonly type: 'default' }
  | { readonly key: string; readonly type: 'custom' }
  | { readonly key: string; readonly type: 'avatar'; readonly avatarId: string };

/** The avatar grid: `default` and `custom` choices (editable accounts only), then the catalog. */
export function buildAvatarGridData(
  unlockedAvatars: ReadonlySet<string>,
  readOnly: boolean,
  customAvatarUrl: string | null,
): AvatarCellItem[] {
  const specials: AvatarCellItem[] = readOnly ? [] : [{ key: 'special-default', type: 'default' }];
  if (!readOnly && customAvatarUrl) specials.push({ key: 'special-custom', type: 'custom' });
  const avatars = AVATAR_IDS.map((avatarId) => ({
    avatarId,
    unlocked: unlockedAvatars.has(avatarId),
    rarity: getItemRarity(avatarId),
  }))
    .sort(compareUnlockedThenRarity)
    .map(({ avatarId }): AvatarCellItem => ({ key: avatarId, type: 'avatar', avatarId }));
  return [...specials, ...avatars];
}
