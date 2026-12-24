/** The unlocks page's collection items: every catalog item of a category, unlocked first. */
import {
  AVATAR_IDS,
  FRAME_IDS,
  FREE_AVATAR_IDS,
  FREE_FRAME_IDS,
  getItemRarity,
  NAME_STYLE_IDS,
  PET_IDS,
  type Rarity,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';

import { compareUnlockedThenRarity } from '@/config/rarityVisual';
import type { CosmeticTab, RarityFilter } from '@/features/product/components/CosmeticTabs';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import {
  cosmeticName,
  FLAIR_NAMES,
  FRAME_NAMES,
  NAME_STYLE_NAMES,
  SEAT_ANIMATION_NAMES,
} from '@/features/product/model/cosmeticNames';

/** One collection item as the unlocks grid shows it. */
export interface UnlockItem {
  readonly id: string;
  readonly displayName: string;
  readonly unlocked: boolean;
  readonly rarity: Rarity;
}

function categoryIds(tab: CosmeticTab): readonly string[] {
  switch (tab) {
    case 'avatar':
      return AVATAR_IDS;
    case 'frame':
      return FRAME_IDS;
    case 'flair':
      return SEAT_FLAIR_IDS;
    case 'nameStyle':
      return NAME_STYLE_IDS;
    case 'effect':
      return PET_IDS;
    case 'seatAnimation':
      return SEAT_ANIMATION_IDS;
  }
}

function displayNameOf(tab: CosmeticTab, id: string, productUi: ClientProductUi): string {
  switch (tab) {
    case 'avatar':
      return productUi.getAvatarDisplayName(id);
    case 'frame':
      return cosmeticName(FRAME_NAMES, id);
    case 'flair':
      return cosmeticName(FLAIR_NAMES, id);
    case 'nameStyle':
      return cosmeticName(NAME_STYLE_NAMES, id);
    case 'effect':
      return productUi.getPetPresentation(id).label;
    case 'seatAnimation':
      return cosmeticName(SEAT_ANIMATION_NAMES, id);
  }
}

/** The owned set: free avatars and frames plus the account's unlocked items. */
export function buildUnlockedSet(unlockedItems: readonly string[]): ReadonlySet<string> {
  return new Set([...FREE_AVATAR_IDS, ...FREE_FRAME_IDS, ...unlockedItems]);
}

/** The ids of every item of `tab` in grid order: unlocked first, then highest rarity first. */
export function orderUnlockIds(tab: CosmeticTab, unlockedSet: ReadonlySet<string>): string[] {
  return categoryIds(tab)
    .map((id) => ({ id, unlocked: unlockedSet.has(id), rarity: getItemRarity(id) }))
    .sort(compareUnlockedThenRarity)
    .map(({ id }) => id);
}

/** Every item of `tab` in grid order (`orderUnlockIds`). */
export function buildUnlockItems(
  tab: CosmeticTab,
  unlockedSet: ReadonlySet<string>,
  productUi: ClientProductUi,
): UnlockItem[] {
  return orderUnlockIds(tab, unlockedSet).map((id) => ({
    id,
    displayName: displayNameOf(tab, id, productUi),
    unlocked: unlockedSet.has(id),
    rarity: getItemRarity(id),
  }));
}

/** Items of one rarity (every item is rated, so nothing else is kept). */
export function filterUnlockItems(
  items: readonly UnlockItem[],
  rarityFilter: RarityFilter,
): readonly UnlockItem[] {
  return rarityFilter === 'all' ? items : items.filter((item) => item.rarity === rarityFilter);
}

/** Progress over the whole category, regardless of the rarity filter. */
export function summarizeProgress(items: readonly UnlockItem[]): {
  readonly unlockedCount: number;
  readonly totalCount: number;
  readonly percent: number;
} {
  const unlockedCount = items.filter((item) => item.unlocked).length;
  const totalCount = items.length;
  if (totalCount === 0) throw new Error('[FAIL-FAST] Empty unlock category');
  const percent =
    unlockedCount === totalCount
      ? 100
      : Math.min(99, Math.round((unlockedCount / totalCount) * 100));
  return { unlockedCount, totalCount, percent };
}
