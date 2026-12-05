/** Runtime contracts shared by gacha producers, persistence, and consumers. */

import {
  failDecode,
  finishObject,
  parseArray,
  parseBoolean,
  parseInteger,
  parseObject,
  parseString,
} from '../../platform/protocol/runtimeDecoder';
import { RARITIES, type Rarity, REWARD_POOL_BY_ID, REWARD_TYPES, type RewardType } from './catalog';
import { DAILY_LOGIN_NORMAL_PACKS } from './earnings';
import { PACK_SIZE, type PackType } from './gacha';

export interface GachaStatus {
  readonly normalPacks: number;
  readonly goldenPacks: number;
  readonly shards: number;
  readonly unlockedCount: number;
}

/** One card out of a pack (also the shape of a legacy draw's result). */
export interface GachaCard {
  readonly rarity: Rarity;
  readonly rewardType: RewardType;
  readonly rewardId: string;
  readonly isNew: boolean;
  readonly isPityTriggered: boolean;
  readonly isDuplicate: boolean;
  readonly shardsAwarded: number;
}

export interface GachaPackCounts {
  readonly normalPacks: number;
  readonly goldenPacks: number;
}

/** POST /gacha/open: the one pack it opened, in dealing order. */
export interface GachaOpenResponse {
  /** The request's idempotency key; the pack's history rows share it. */
  readonly packId: string;
  readonly packType: PackType;
  readonly cards: readonly GachaCard[];
  readonly totalShardsAwarded: number;
  readonly remaining: GachaPackCounts;
}

/**
 * The largest ticket-era draw (the retired ten-draw). It bounds only the replay of a draw an older
 * client left pending; no new draw is ever accepted.
 */
export const LEGACY_DRAW_MAX_COUNT = 10;

/**
 * A ticket-era POST /gacha/draw response, as the idempotency ledger stored it. Only replays of
 * draws committed before the pack migration return it (phase 1 of retiring /gacha/draw).
 */
export interface GachaLegacyDrawResponse {
  readonly results: readonly GachaCard[];
  readonly totalShardsAwarded: number;
  readonly remaining: {
    readonly normalDraws: number;
    readonly goldenDraws: number;
  };
}

export type GachaDailyRewardResponse =
  | {
      readonly claimed: true;
      readonly normalPacksAdded: typeof DAILY_LOGIN_NORMAL_PACKS;
    }
  | {
      readonly claimed: false;
      readonly reason: 'cooldown';
    };

export interface GachaExchangeResponse {
  readonly rewardId: string;
  readonly rewardType: RewardType;
  readonly rarity: Rarity;
  readonly cost: number;
  readonly remainingShards: number;
}

function parseNonnegativeInteger(value: unknown, path: string): number {
  const parsed = parseInteger(value, path);
  if (parsed < 0) return failDecode(path, 'a non-negative safe integer');
  return parsed;
}

function parseRarity(value: unknown, path: string): Rarity {
  const parsed = parseString(value, path);
  for (const rarity of RARITIES) {
    if (parsed === rarity) return rarity;
  }
  return failDecode(path, 'a registered reward rarity');
}

function parseRewardType(value: unknown, path: string): RewardType {
  const parsed = parseString(value, path);
  for (const rewardType of REWARD_TYPES) {
    if (parsed === rewardType) return rewardType;
  }
  return failDecode(path, 'a registered reward type');
}

function parseRewardId(value: unknown, path: string): string {
  const parsed = parseString(value, path);
  if (!REWARD_POOL_BY_ID.has(parsed)) return failDecode(path, 'a registered reward ID');
  return parsed;
}

function assertRewardIdentity(
  rewardId: string,
  rarity: Rarity,
  rewardType: RewardType,
  path: string,
): void {
  const reward = REWARD_POOL_BY_ID.get(rewardId);
  if (reward === undefined) {
    throw new Error(`[FAIL-FAST] Registered reward ${rewardId} disappeared from the catalog`);
  }
  if (reward.rarity !== rarity || reward.type !== rewardType) {
    throw new Error(`${path} metadata must match reward ${rewardId}`);
  }
}

function parseCard(value: unknown, path: string): GachaCard {
  const raw = parseObject(value, path);
  const parsed = finishObject(
    raw,
    {
      rarity: parseRarity(raw.rarity, `${path}.rarity`),
      rewardType: parseRewardType(raw.rewardType, `${path}.rewardType`),
      rewardId: parseRewardId(raw.rewardId, `${path}.rewardId`),
      isNew: parseBoolean(raw.isNew, `${path}.isNew`),
      isPityTriggered: parseBoolean(raw.isPityTriggered, `${path}.isPityTriggered`),
      isDuplicate: parseBoolean(raw.isDuplicate, `${path}.isDuplicate`),
      shardsAwarded: parseNonnegativeInteger(raw.shardsAwarded, `${path}.shardsAwarded`),
    },
    path,
  );
  if (parsed.isNew === parsed.isDuplicate) {
    throw new Error(`${path}.isNew must be the inverse of isDuplicate`);
  }
  assertRewardIdentity(parsed.rewardId, parsed.rarity, parsed.rewardType, path);
  return parsed;
}

export function parseGachaStatus(value: unknown): GachaStatus {
  const path = 'GachaStatus';
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      normalPacks: parseNonnegativeInteger(raw.normalPacks, `${path}.normalPacks`),
      goldenPacks: parseNonnegativeInteger(raw.goldenPacks, `${path}.goldenPacks`),
      shards: parseNonnegativeInteger(raw.shards, `${path}.shards`),
      unlockedCount: parseNonnegativeInteger(raw.unlockedCount, `${path}.unlockedCount`),
    },
    path,
  );
}

function parsePackType(value: unknown, path: string): PackType {
  const parsed = parseString(value, path);
  if (parsed === 'normal' || parsed === 'golden') return parsed;
  return failDecode(path, "'normal' or 'golden'");
}

function assertShardTotal(cards: readonly GachaCard[], total: number, path: string): void {
  const calculated = cards.reduce((sum, card) => sum + card.shardsAwarded, 0);
  if (total !== calculated) {
    throw new Error(`${path}.totalShardsAwarded must equal the card shard sum`);
  }
}

export function parseGachaOpenResponse(value: unknown): GachaOpenResponse {
  const path = 'GachaOpenResponse';
  const raw = parseObject(value, path);
  const remainingPath = `${path}.remaining`;
  const remainingRaw = parseObject(raw.remaining, remainingPath);
  const cards = parseArray(raw.cards, `${path}.cards`, parseCard);
  if (cards.length !== PACK_SIZE) return failDecode(`${path}.cards`, `${PACK_SIZE} cards`);
  const pityCards = cards.filter((card) => card.isPityTriggered);
  if (pityCards.length > 1 || (pityCards.length === 1 && cards.at(-1) !== pityCards[0])) {
    return failDecode(`${path}.cards`, 'at most one pity card, the last one');
  }
  const packId = parseString(raw.packId, `${path}.packId`);
  if (packId.length === 0) return failDecode(`${path}.packId`, 'a non-empty string');
  const parsed = finishObject(
    raw,
    {
      packId,
      packType: parsePackType(raw.packType, `${path}.packType`),
      cards,
      totalShardsAwarded: parseNonnegativeInteger(
        raw.totalShardsAwarded,
        `${path}.totalShardsAwarded`,
      ),
      remaining: finishObject(
        remainingRaw,
        {
          normalPacks: parseNonnegativeInteger(
            remainingRaw.normalPacks,
            `${remainingPath}.normalPacks`,
          ),
          goldenPacks: parseNonnegativeInteger(
            remainingRaw.goldenPacks,
            `${remainingPath}.goldenPacks`,
          ),
        },
        remainingPath,
      ),
    },
    path,
  );
  assertShardTotal(parsed.cards, parsed.totalShardsAwarded, path);
  return parsed;
}

export function parseGachaLegacyDrawResponse(value: unknown): GachaLegacyDrawResponse {
  const path = 'GachaLegacyDrawResponse';
  const raw = parseObject(value, path);
  const remainingPath = `${path}.remaining`;
  const remainingRaw = parseObject(raw.remaining, remainingPath);
  const results = parseArray(raw.results, `${path}.results`, parseCard);
  if (results.length === 0) return failDecode(`${path}.results`, 'a non-empty array');

  const parsed = finishObject(
    raw,
    {
      results,
      totalShardsAwarded: parseNonnegativeInteger(
        raw.totalShardsAwarded,
        `${path}.totalShardsAwarded`,
      ),
      remaining: finishObject(
        remainingRaw,
        {
          normalDraws: parseNonnegativeInteger(
            remainingRaw.normalDraws,
            `${remainingPath}.normalDraws`,
          ),
          goldenDraws: parseNonnegativeInteger(
            remainingRaw.goldenDraws,
            `${remainingPath}.goldenDraws`,
          ),
        },
        remainingPath,
      ),
    },
    path,
  );
  assertShardTotal(parsed.results, parsed.totalShardsAwarded, path);
  return parsed;
}

export function parseGachaDailyRewardResponse(value: unknown): GachaDailyRewardResponse {
  const path = 'GachaDailyRewardResponse';
  const raw = parseObject(value, path);
  const claimed = parseBoolean(raw.claimed, `${path}.claimed`);
  if (!claimed) {
    if (raw.reason !== 'cooldown') return failDecode(`${path}.reason`, 'cooldown');
    return finishObject(raw, { claimed: false, reason: 'cooldown' }, path);
  }
  if (raw.normalPacksAdded !== DAILY_LOGIN_NORMAL_PACKS) {
    return failDecode(`${path}.normalPacksAdded`, `exactly ${DAILY_LOGIN_NORMAL_PACKS}`);
  }
  return finishObject(raw, { claimed: true, normalPacksAdded: DAILY_LOGIN_NORMAL_PACKS }, path);
}

export function parseGachaExchangeResponse(value: unknown): GachaExchangeResponse {
  const path = 'GachaExchangeResponse';
  const raw = parseObject(value, path);
  const parsed = finishObject(
    raw,
    {
      rewardId: parseRewardId(raw.rewardId, `${path}.rewardId`),
      rewardType: parseRewardType(raw.rewardType, `${path}.rewardType`),
      rarity: parseRarity(raw.rarity, `${path}.rarity`),
      cost: parseNonnegativeInteger(raw.cost, `${path}.cost`),
      remainingShards: parseNonnegativeInteger(raw.remainingShards, `${path}.remainingShards`),
    },
    path,
  );
  assertRewardIdentity(parsed.rewardId, parsed.rarity, parsed.rewardType, path);
  return parsed;
}
