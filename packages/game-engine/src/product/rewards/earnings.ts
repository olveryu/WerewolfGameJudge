/** Product-level card-pack earning policy: what each source gives, in packs. */

/** Normal packs every finished game gives each rewarded participant — one rule for every game, werewolf included. */
export const GAME_NORMAL_PACKS = 1;

/** Per-game completion rewards: XP and the daily completion target. */
export const GAME_COMPLETION_REWARDS = {
  fibking: { xpEarned: 5, dailyCompletionTarget: 5 },
  pictionary: { xpEarned: 15, dailyCompletionTarget: 1 },
  undercover: { xpEarned: 5, dailyCompletionTarget: 5 },
  storyrelay: { xpEarned: 15, dailyCompletionTarget: 1 },
  drawguess: { xpEarned: 15, dailyCompletionTarget: 1 },
  // Main-tier session game (design D6-Q5: 2/3 of werewolf XP_BASE=50).
  avalon: { xpEarned: 33, dailyCompletionTarget: 1 },
  // TODO(new-game): confirm the completion reward amounts for spotmatch.
  spotmatch: { xpEarned: 5, dailyCompletionTarget: 5 },
  // TODO(new-game): confirm the completion reward amounts for secrethitler.
  secrethitler: { xpEarned: 33, dailyCompletionTarget: 1 },
  // TODO(new-game): confirm the completion reward amounts for decrypto.
  decrypto: { xpEarned: 15, dailyCompletionTarget: 1 },
  drawbluff: { xpEarned: 15, dailyCompletionTarget: 1 },
  forehead: { xpEarned: 5, dailyCompletionTarget: 5 },
} as const;

/** Golden packs a level-up gives. */
export const LEVEL_UP_GOLDEN_PACKS = 1;
/** Golden packs for reaching a game's daily completion target. */
export const DAILY_COMPLETION_GOLDEN_PACKS = 1;
/** Normal packs the daily login gives. */
export const DAILY_LOGIN_NORMAL_PACKS = 1;
/** Packs a new account starts with. */
export const WELCOME_PACKS = { normalPacks: 1, goldenPacks: 1 } as const;

/** Starting humans a werewolf game needs for an MVP award. */
export const MVP_MIN_HUMAN_PLAYERS = 6;
/** Starting humans from which the MVP award doubles. */
export const MVP_LARGE_GAME_HUMAN_PLAYERS = 10;

/**
 * The single werewolf MVP award, from the immutable starting human roster: none below 6 humans,
 * 1 golden pack for 6–9, 2 from 10.
 */
export function getMvpGoldenPacks(humanPlayerCount: number): number {
  if (!Number.isSafeInteger(humanPlayerCount) || humanPlayerCount < 0) {
    throw new Error('[FAIL-FAST] MVP human player count must be a nonnegative safe integer');
  }
  if (humanPlayerCount < MVP_MIN_HUMAN_PLAYERS) return 0;
  return humanPlayerCount < MVP_LARGE_GAME_HUMAN_PLAYERS ? 1 : 2;
}
