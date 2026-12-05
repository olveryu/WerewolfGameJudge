/**
 * gacha - Gacha probability engine (pure functions)
 *
 * Core: rollRarity() computes rarity from draw type + pity,
 *       selectReward() randomly picks an item from the target rarity pool (duplicates allowed).
 * Random values are injected by callers; functions themselves have no side effects.
 *
 * @remarks pityCount forces an upgrade on the 5th attempt (>= PITY_THRESHOLD - 1). Owned items
 *   can still be rolled and are converted to shard compensation.
 */

import { randomPick, type Rng } from '../../platform/random';
import type { Rarity, RewardItem } from './catalog';
import { REWARD_POOL, SHARD_VALUES } from './catalog';

/** Draw type: normal / golden. */
export type DrawType = 'normal' | 'golden';

/**
 * How many consecutive draws without triggering high rarity before forced pity. It is also the
 * size of a multi-draw: a pack is one pity window, so a full pack always holds a pity-tier card
 * (「5 张 · 至少 1 张稀有以上」).
 */
export const PITY_THRESHOLD = 5;

/**
 * The ten-draw older clients can still send or replay while phase 1 is deployed: the worker
 * serves it, the web client replays a pending one. Phase 2 deletes it once the worker's
 * `legacy multi-draw count` log has stayed empty for 24h.
 */
export const LEGACY_MULTI_DRAW = 10;

/** Normal draw probabilities (%), total = 100 */
export const NORMAL_RATES: Readonly<Record<Rarity, number>> = {
  mythic: 0.15,
  legendary: 2,
  epic: 3.5,
  rare: 8,
  common: 86.35,
};

/** Golden draw probabilities (%), total = 100 */
export const GOLDEN_RATES: Readonly<Record<Rarity, number>> = {
  mythic: 0.4,
  legendary: 4,
  epic: 6.5,
  rare: 18,
  common: 71.1,
};

/** Rarity order used to enforce the pity floor. */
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
 * Roll rarity based on draw type and pity count.
 *
 * Pity rules:
 * - Normal draw: 5 consecutive draws without Rare+ -> guaranteed Rare+
 * - Golden draw: 5 consecutive draws without Epic+ -> guaranteed Epic+
 * - A stored count at or past the threshold (written before 0098 capped it, or by the old worker
 *   during the deploy window) is a pity draw too, so it converges on the next draw.
 *
 * @param drawType - 'normal' | 'golden'
 * @param pityCount - current pity count (0-4)
 * @param randomValue - random float in [0, 100)
 * @returns { rarity, pityReset, pityForced } — pityReset: the count goes back to 0;
 *   pityForced: this was a pity draw and the floor raised the roll (the 「保底」 tag)
 */
export function rollRarity(
  drawType: DrawType,
  pityCount: number,
  randomValue: number,
): { rarity: Rarity; pityReset: boolean; pityForced: boolean } {
  if (!Number.isSafeInteger(pityCount) || pityCount < 0) {
    throw new Error(`[FAIL-FAST] Pity count must be a non-negative integer: ${pityCount}`);
  }
  if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 100) {
    throw new Error(`[FAIL-FAST] Rarity roll must be in [0, 100): ${randomValue}`);
  }
  const rates = drawType === 'golden' ? GOLDEN_RATES : NORMAL_RATES;
  const isPityTrigger = pityCount >= PITY_THRESHOLD - 1; // pityCount=4 -> 5th attempt

  // Normal roll (pity also uses same probability table, only clamps lower bound)
  const rarity: Rarity = rollFromRates(rates, randomValue);

  if (isPityTrigger) {
    // Pity triggered: results below pity floor clamp to floor; high rarity probabilities unchanged
    const pityFloor: Rarity = drawType === 'golden' ? 'epic' : 'rare';
    const pityForced = RARITY_ORDER.indexOf(rarity) < RARITY_ORDER.indexOf(pityFloor);
    return { rarity: pityForced ? pityFloor : rarity, pityReset: true, pityForced };
  }

  // Determine whether to reset pity
  const resetsNormalPity = rarity !== 'common'; // Rare/Epic/Legendary reset
  const resetsGoldenPity = RARITY_ORDER.indexOf(rarity) >= RARITY_ORDER.indexOf('epic');
  const pityReset = drawType === 'golden' ? resetsGoldenPity : resetsNormalPity;

  return { rarity, pityReset, pityForced: false };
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
