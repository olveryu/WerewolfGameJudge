/**
 * FibKing guidance matrix: every (phase × viewer) cell declared in
 * fibGuidanceMatrix.ts is held true against createFibPlayerActions,
 * using the same hand-built state literals as fibRoomAdapter.test.ts
 * (this game's established adapter-test idiom).
 */
import {
  type FibPhase,
  type FibRound,
  type FibState,
} from '@game-judge/game-engine/games/fibking/public';

import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';

import { FIBKING_GUIDANCE_MATRIX } from '../fibGuidanceMatrix';
import { createFibPlayerActions } from '../fibRoomAdapter';

const FIB_PHASES: readonly FibPhase[] = [
  'lobby',
  'preparing',
  'preparationFailed',
  'viewing',
  'ongoing',
  'ended',
];

function baseRound(viewedSeats: readonly number[]): FibRound {
  return {
    roundId: 'round-1',
    word: '山谷',
    definition: {
      coreMeaning: '两山之间低洼而且狭长的自然地形区域。',
      usageNote: '常用于描述山地之间可供河流或道路穿行的低地。',
    },
    source: 'local',
    roles: { guesserSeat: 1, honestSeat: 2 },
    viewedSeats,
    guesses: [],
  };
}

function stateFor(phase: FibPhase): FibState {
  const base = {
    gameType: 'fibking' as const,
    roomCode: '4321',
    hostUserId: 'host',
    config: { numberOfPlayers: 4, includesAdultWords: false },
    roster: {
      0: { userId: 'host', seat: 0, profile: { displayName: '房主' } },
      1: { userId: 'u1', seat: 1, profile: { displayName: 'P1' } },
    },
    usedWords: [],
  };
  switch (phase) {
    case 'lobby':
      return { ...base, phase, pendingRound: null, preparationFailure: null, round: null };
    case 'preparing':
      return {
        ...base,
        phase,
        pendingRound: { roundId: 'round-1', requestedAt: 1, stage: 'selecting' },
        preparationFailure: null,
        round: null,
      };
    case 'preparationFailed':
      return {
        ...base,
        phase,
        pendingRound: null,
        preparationFailure: {
          roundId: 'round-1',
          requestedAt: 1,
          failedAt: 8_001,
          failureCode: 'selectionFailed',
        },
        round: null,
      };
    case 'viewing':
      return {
        ...base,
        phase,
        pendingRound: null,
        preparationFailure: null,
        round: baseRound([]),
      };
    case 'ongoing':
      return {
        ...base,
        phase,
        pendingRound: null,
        preparationFailure: null,
        round: baseRound([0, 1, 2, 3]),
      };
    case 'ended':
      return {
        ...base,
        phase,
        pendingRound: null,
        preparationFailure: null,
        round: baseRound([0, 1, 2, 3]),
      };
  }
}

type Viewer = 'host' | 'seated' | 'spectator';

function bottomMessage(state: FibState, viewer: Viewer): string | null {
  const playerActions = createFibPlayerActions({
    state,
    isHost: viewer === 'host',
    viewerSeat: viewer === 'host' ? 0 : viewer === 'seated' ? 1 : null,
    openIdentity: vi.fn(),
    review: state.phase === 'ended' ? { isEnabled: true, onPress: vi.fn() } : null,
  });
  expectZoneHierarchy(
    {
      gameType: 'fibking',
      phase: state.phase,
      step: null,
      playerActions,
      hostManagement: null,
    },
    `${state.phase} x ${viewer}`,
  );
  return playerActions.message;
}

describe('FIBKING_GUIDANCE_MATRIX', () => {
  it('covers exactly the FibPhase union, each exempt cell with a reason', () => {
    expect(Object.keys(FIBKING_GUIDANCE_MATRIX).sort()).toEqual([...FIB_PHASES].sort());
    for (const row of Object.values(FIBKING_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(FIB_PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = FIBKING_GUIDANCE_MATRIX[phase][viewer];
      const message = bottomMessage(state, viewer);
      if (cell.kind === 'message') {
        if (typeof message !== 'string' || message === '') {
          throw new Error(
            `${phase} x ${viewer}: declared a message cell, got ${JSON.stringify(message)}`,
          );
        }
      } else if (message !== null) {
        throw new Error(
          `${phase} x ${viewer}: declared exempt (${cell.reason}), got ${JSON.stringify(message)}`,
        );
      }
    }
  });
});

describe('viewing phase host line', () => {
  function hostLine(viewedSeats: readonly number[]): string | null {
    const state = stateFor('viewing');
    if (state.phase !== 'viewing') throw new Error(`stateFor('viewing') returned ${state.phase}`);
    return bottomMessage({ ...state, round: baseRound(viewedSeats) }, 'host');
  }

  it('waits only after the host views and until everyone has viewed', () => {
    expect(hostLine([])).toBeNull();
    expect(bottomMessage(stateFor('viewing'), 'seated')).toBeNull();
    expect(hostLine([0])).toBe('还差 1 人查看');
    expect(hostLine([0, 1])).toBe('全员已查看');
  });
});
