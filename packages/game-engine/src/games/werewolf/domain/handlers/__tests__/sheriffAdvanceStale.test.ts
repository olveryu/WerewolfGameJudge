/**
 * Regression: a resent or double-tapped `werewolf.sheriff.advance` must not
 * skip a phase the host never saw. Clients name the phase they advance from;
 * a mismatch is rejected as stale. Legacy clients (no fromPhase) still advance.
 */

import { handleAdvanceSheriffElection } from '@game-judge/game-engine/games/werewolf/domain/handlers/sheriffElectionHandler';
import type { HandlerContext } from '@game-judge/game-engine/games/werewolf/domain/handlers/types';
import type { AdvanceSheriffElectionIntent } from '@game-judge/game-engine/games/werewolf/domain/intents/types';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/domain/models/GameStatus';
import type { GameState } from '@game-judge/game-engine/games/werewolf/public';

import { expectError, expectSuccess, TEST_HANDLER_EXECUTION } from './handlerTestUtils';

function createRegistrationState(): GameState {
  return {
    gameType: 'werewolf',
    roomCode: 'TEST',
    hostUserId: 'host-1',
    status: GameStatus.Day,
    templateRoles: ['villager', 'wolf', 'seer'],
    players: { 0: null, 1: null, 2: null },
    roleViewedSeats: [],
    nightState: null,
    isAudioPlaying: false,
    audioBatchId: 0,
    gameSequence: 0,
    pendingAudioEffects: [],
    roster: {},
    sheriffElection: {
      phase: 'registration',
      registeredSeats: [],
      withdrawnSeats: [],
      completedRounds: [],
    },
  };
}

function advance(fromPhase?: AdvanceSheriffElectionIntent['fromPhase']) {
  const context: HandlerContext = {
    state: createRegistrationState(),
    myUserId: 'host-1',
    mySeat: 0,
  };
  return handleAdvanceSheriffElection(
    { type: 'ADVANCE_SHERIFF_ELECTION', ...(fromPhase === undefined ? {} : { fromPhase }) },
    context,
    TEST_HANDLER_EXECUTION,
  );
}

describe('handleAdvanceSheriffElection stale-phase guard', () => {
  it('advances when fromPhase matches the current phase', () => {
    expect(expectSuccess(advance('registration')).actions.length).toBeGreaterThan(0);
  });

  it('rejects a stale advance whose fromPhase the election already left', () => {
    expect(expectError(advance('candidateSpeech')).reason).toBe('invalid_election_phase');
  });

  it('still advances for legacy clients that omit fromPhase', () => {
    expect(expectSuccess(advance()).actions.length).toBeGreaterThan(0);
  });
});
