/**
 * gacha - Card pack engine (pure functions)
 *
 * Core: openPack() opens one pack of PACK_SIZE cards: each card's rarity is rolled from the
 *       pack's rate table and an item is picked from that rarity's pool (duplicates allowed).
 * Random values are injected by callers; functions themselves have no side effects.
 *
 * @remarks The floor lives inside the pack: when the first PACK_SIZE - 1 cards all fall below the
 *   pack's floor, the last card is raised to it (「5 张 · 至少 1 张稀有以上」, golden 「史诗以上」).
 *   Nothing carries across packs. Owned items can still be rolled and are converted to shards.
 */

import { randomPick, type Rng } from '../../platform/random';
import type { Rarity, RewardItem } from './catalog';
import { REWARD_POOL, SHARD_VALUES } from './catalog';

/** Pack type: normal / golden. */
export type PackType = 'normal' | 'golden';

/** Cards in one pack. */
export const PACK_SIZE = 5;

/** Normal pack probabilities (%), total = 100 */
export const NORMAL_RATES: Readonly<Record<Rarity, number>> = {
  mythic: 0.06,
  legendary: 0.8,
  epic: 1.4,
  rare: 6,
  common: 91.74,
};

/** Golden pack probabilities (%), total = 100 */
export const GOLDEN_RATES: Readonly<Record<Rarity, number>> = {
  mythic: 0.3,
  legendary: 3,
  epic: 4.5,
  rare: 15,
  common: 77.2,
};

/** The lowest rarity a pack is sure to hold. */
export const PACK_FLOOR: Readonly<Record<PackType, Rarity>> = {
  normal: 'rare',
  golden: 'epic',
};

/** Rarity order used to enforce the pack floor. */
const RARITY_ORDER: readonly Rarity[] = ['common', 'rare', 'epic', 'legendary', 'mythic'];

const REWARD_POOLS_BY_RARITY: Readonly<Record<Rarity, readonly RewardItem[]>> = {
  mythic: REWARD_POOL.filter((item) => item.rarity === 'mythic'),
  common: REWARD_POOL.filter((item) => item.rarity === 'common'),
  rare: REWARD_POOL.filter((item) => item.rarity === 'rare'),
  epic: REWARD_POOL.filter((item) => item.rarity === 'epic'),
  legendary: REWARD_POOL.filter((item) => item.rarity === 'legendary'),
};

for (const [rarity, pool] of Object.entries(REWARD_POOLS_BY_RARITY)) {
  if (pool.length === 0) {
    throw new Error(`[FAIL-FAST] Reward catalog has no ${rarity} items`);
  }
}

/**
 * Roll one card's rarity from the pack's rate table.
 *
 * @param packType - 'normal' | 'golden'
 * @param randomValue - random float in [0, 100)
 */
export function rollRarity(packType: PackType, randomValue: number): Rarity {
  if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 100) {
    throw new Error(`[FAIL-FAST] Rarity roll must be in [0, 100): ${randomValue}`);
  }
  return rollFromRates(packType === 'golden' ? GOLDEN_RATES : NORMAL_RATES, randomValue);
}

/** selectReward return result */
interface SelectRewardResult {
  readonly reward: RewardItem;
  /** Whether the player already owns the item */
  readonly isDuplicate: boolean;
  /** Shards awarded on duplicate (0 if not duplicate) */
  readonly shardsAwarded: number;
}

/**
 * Randomly pick an item from the target rarity pool. Duplicates allowed; on duplicate, compute shard reward.
 *
 * @param targetRarity - target rarity
 * @param unlockedIds - set of item IDs the player already owns (used for duplicate detection)
 * @param rng - random number generator returning a float in [0, 1)
 * @returns selected item + duplicate flag + shard reward
 */
export function selectReward(
  targetRarity: Rarity,
  unlockedIds: ReadonlySet<string>,
  rng: Rng,
): SelectRewardResult {
  const pool = REWARD_POOLS_BY_RARITY[targetRarity];
  const reward = randomPick(pool, rng);
  const isDuplicate = unlockedIds.has(reward.id);
  return {
    reward,
    isDuplicate,
    shardsAwarded: isDuplicate ? SHARD_VALUES[reward.rarity] : 0,
  };
}

/** One card out of a pack. */
export interface PackCard {
  readonly reward: RewardItem;
  readonly rarity: Rarity;
  readonly isDuplicate: boolean;
  readonly shardsAwarded: number;
  /** The floor raised this card (the 「保底」 tag); only ever the last card. */
  readonly isPityTriggered: boolean;
}

/**
 * Open one pack: PACK_SIZE cards in dealing order. A card already owned, or already dealt earlier
 * in this pack, is a duplicate and pays shards.
 *
 * @param packType - 'normal' | 'golden'
 * @param unlockedIds - item IDs the player owns before the pack
 * @param rng - random number generator returning a float in [0, 1)
 */
export function openPack(
  packType: PackType,
  unlockedIds: ReadonlySet<string>,
  rng: Rng,
): readonly PackCard[] {
  const floor = RARITY_ORDER.indexOf(PACK_FLOOR[packType]);
  const owned = new Set(unlockedIds);
  const cards: PackCard[] = [];
  let reachedFloor = false;
  for (let index = 0; index < PACK_SIZE; index++) {
    const rolled = rollRarity(packType, rng() * 100);
    const isLast = index === PACK_SIZE - 1;
    const isPityTriggered = isLast && !reachedFloor && RARITY_ORDER.indexOf(rolled) < floor;
    const rarity = isPityTriggered ? PACK_FLOOR[packType] : rolled;
    if (RARITY_ORDER.indexOf(rarity) >= floor) reachedFloor = true;
    const { reward, isDuplicate, shardsAwarded } = selectReward(rarity, owned, rng);
    owned.add(reward.id);
    cards.push({ reward, rarity, isDuplicate, shardsAwarded, isPityTriggered });
  }
  return cards;
}

// ── Internal helpers ──────────────────────────────────────────────────────

/** Roll using full probability table */
function rollFromRates(rates: Readonly<Record<Rarity, number>>, value: number): Rarity {
  let cumulative = 0;
  cumulative += rates.mythic;
  if (value < cumulative) return 'mythic';
  cumulative += rates.legendary;
  if (value < cumulative) return 'legendary';
  cumulative += rates.epic;
  if (value < cumulative) return 'epic';
  cumulative += rates.rare;
  if (value < cumulative) return 'rare';
  return 'common';
}
