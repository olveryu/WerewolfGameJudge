/**
 * Player-facing words for what games and other sources give, written from the engine's earning
 * policy (`product/rewards/earnings.ts`) so no screen restates a count of its own.
 */
import {
  DAILY_LOGIN_NORMAL_PACKS,
  GAME_NORMAL_PACKS,
  LEVEL_UP_GOLDEN_PACKS,
  MVP_MIN_HUMAN_PLAYERS,
  type PackType,
} from '@game-judge/game-engine/product/rewards';

/** What every rewarded finish adds besides XP: 「1 个普通卡包」. */
export const GAME_PACK_REWARD_TEXT = `${GAME_NORMAL_PACKS} 个普通卡包`;

/** The gacha page's one-line summary of the everyday sources. */
export const PACK_SOURCES_TEXT = `每局 +${GAME_NORMAL_PACKS} 包 · 每日登录 +${DAILY_LOGIN_NORMAL_PACKS} 包 · 升级 +${LEVEL_UP_GOLDEN_PACKS} 黄金包`;

/**
 * The daily-target source, said one way everywhere: each game but werewolf counts its own finishes
 * of the day and gives a golden pack at its target (`dailyCompletionTarget`; the per-game counts
 * are listed in the rate disclosure).
 */
export const DAILY_TARGET_SOURCE_TEXT = '同一游戏当天打满局数';

/** How to come by a pack of each type, for its empty pool. */
export const PACK_HOW_TO_GET_TEXT: Readonly<Record<PackType, string>> = {
  normal: `每局结束 +${GAME_NORMAL_PACKS} 包，每日登录 +${DAILY_LOGIN_NORMAL_PACKS} 包`,
  golden: `${DAILY_TARGET_SOURCE_TEXT}、升级，或拿狼人杀 MVP（${MVP_MIN_HUMAN_PLAYERS} 名真人起）可得`,
};
