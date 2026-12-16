/** The shard exchange grid's items: one category's exchangeable rewards, unowned first. */
import {
  type Rarity,
  REWARD_POOL,
  type RewardType,
  SHARD_COSTS,
} from '@game-judge/game-engine/product/rewards';

import { RARITY_ORDER } from '@/config/rarityVisual';
import type { CosmeticTab, RarityFilter } from '@/features/product/components/CosmeticTabs';

const REWARD_TYPE_OF_TAB: Readonly<Record<CosmeticTab, RewardType>> = {
  avatar: 'avatar',
  frame: 'frame',
  flair: 'seatFlair',
  nameStyle: 'nameStyle',
  effect: 'roleRevealEffect',
  seatAnimation: 'seatAnimation',
};

export interface ExchangeItem {
  type: RewardType;
  id: string;
  rarity: Rarity;
  cost: number;
  isOwned: boolean;
}

/** The tab's items: unowned first, then by rarity (mythic first). */
export function buildExchangeItems(
  tab: CosmeticTab,
  rarityFilter: RarityFilter,
  unlockedItems: ReadonlySet<string>,
): ExchangeItem[] {
  const rewardType = REWARD_TYPE_OF_TAB[tab];
  return REWARD_POOL.filter(
    (item) => item.type === rewardType && (rarityFilter === 'all' || item.rarity === rarityFilter),
  )
    .map((item) => ({
      type: item.type,
      id: item.id,
      rarity: item.rarity,
      cost: SHARD_COSTS[item.rarity],
      isOwned: unlockedItems.has(item.id),
    }))
    .sort((a, b) => {
      if (a.isOwned !== b.isOwned) return a.isOwned ? 1 : -1;
      return RARITY_ORDER.indexOf(a.rarity) - RARITY_ORDER.indexOf(b.rarity);
    });
}
