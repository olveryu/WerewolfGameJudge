import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { GAME_COMPLETION_REWARDS } from '@game-judge/game-engine/product/rewards';

type CompletionGame = keyof typeof GAME_COMPLETION_REWARDS;
const seatMatches = {
  werewolf: {
    policy: 'levelRoll',
    visibilityDelayMs: 2 * 60 * 60 * 1000,
    statsSource: 'seats',
    accountClock: 'settlement',
  },
} as const;

export type MatchGame = CompletionGame | keyof typeof seatMatches;

export function isCompletionGame(gameType: GameType): gameType is CompletionGame {
  return Object.hasOwn(GAME_COMPLETION_REWARDS, gameType);
}

export function isMatchGame(gameType: GameType): gameType is MatchGame {
  return isCompletionGame(gameType) || Object.hasOwn(seatMatches, gameType);
}

export function matchPolicy(gameType: MatchGame) {
  if (!isCompletionGame(gameType)) return seatMatches[gameType];
  return {
    policy: 'flat',
    ...GAME_COMPLETION_REWARDS[gameType],
    visibilityDelayMs: 0,
    statsSource: 'facts',
    accountClock: 'delivery',
  } as const;
}
