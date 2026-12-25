/**
 * Review-oriented Werewolf GameState fixtures for client tests.
 *
 * The night report reads the settled night, so the fixture plays a real
 * night through engine commands instead of assembling state by hand.
 */

import type { GameState, RoleId } from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import {
  projectWerewolfStateForUser,
  type WerewolfView,
} from '@game-judge/game-engine/games/werewolf/public';
import { STEP_SKIP_ACTION_KEY } from '@game-judge/game-engine/platform/steps';

import { playBoardNight } from '@/games/werewolf/room/__tests__/harness/engineNight';

import type { ReviewTestRounds } from './reviewTestRounds';
import { buildWerewolfTestState } from './werewolfState';

/** Five seats: 1号 wolf, 2号 guard, 3号 witch, 4号 seer, 5号 villager. */
const FIVE_SEAT_ROLES: readonly RoleId[] = ['wolf', 'guard', 'witch', 'seer', 'villager'];

const SKIP = { actionKey: STEP_SKIP_ACTION_KEY } as const;

/**
 * The five seats after a first night in which only the wolf acted and
 * closed on 5号; at Day unless overridden.
 */
export function makeSettledNightState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...playBoardNight(FIVE_SEAT_ROLES, {
      choices: {
        guardProtect: SKIP,
        wolfKill: { actionKey: 'wolfKill', seats: [4] },
        witchAction: SKIP,
        seerCheck: SKIP,
      },
    }),
    status: GameStatus.Day,
    ...overrides,
  };
}

export const WEREWOLF_REVIEW_ROUNDS: ReviewTestRounds<WerewolfView> = {
  lobby: () => projectWerewolfStateForUser(buildWerewolfTestState(), 'host'),
  // A closed round the host walked through: night info read and a seat granted, so the host
  // reads the review (werewolfReview's host gate).
  ended: () => {
    const state = makeSettledNightState({
      status: GameStatus.Ended,
      lastNightInfoConfirmed: true,
      nightReviewAllowedSeats: [1],
    });
    return projectWerewolfStateForUser(state, state.hostUserId);
  },
  nextRound: (ended) => ({ ...ended, gameSequence: ended.gameSequence + 1 }),
};
