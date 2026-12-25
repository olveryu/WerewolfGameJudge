/** Tests for the privacy-preserving sheriff-election UI projection. */

import type { GameState } from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';

import { createSheriffElectionViewModel } from '@/games/werewolf/room/day/sheriffElectionViewModel';
import { werewolfSeatView } from '@/test-utils/werewolfState';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';

const PLAYERS: GameState['players'] = {
  0: { seat: 0, role: 'wolf' },
  1: { seat: 1, role: 'seer' },
  2: { seat: 2, role: 'hunter' },
  3: { seat: 3, role: 'villager' },
};

const ROSTER: NonNullable<GameState['roster']> = {
  0: { seat: 0, userId: 'host-1', profile: { displayName: 'Alice' } },
  1: { seat: 1, userId: 'user-1', profile: { displayName: 'Bob' } },
  2: { seat: 2, userId: 'user-2', profile: { displayName: 'Chen' } },
  3: { seat: 3, userId: 'user-3', profile: { displayName: 'Dana' } },
};

function createLocalState(overrides: Partial<GameState>): GameState {
  return buildWerewolfTestState({
    status: GameStatus.Day,
    templateRoles: ['wolf', 'seer', 'hunter', 'villager'],
    players: PLAYERS,
    roleViewedSeats: [0, 1, 2, 3],
    roster: ROSTER,
    rules: { isSheriffElectionEnabled: true },
    lastNightDeaths: [],
    ...overrides,
  });
}

describe('createSheriffElectionViewModel', () => {
  it('hides candidate records during registration while deriving personal actions', () => {
    const gameState = createLocalState({
      sheriffElection: {
        phase: 'registration',
        decisionSerial: 1,
        registeredSeats: [1, 0],
        withdrawnSeats: [],
        completedRounds: [],
      },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 0),
      effectiveSeat: 0,
      isHost: false,
    });

    expect(viewModel).toMatchObject({
      phaseTitle: '报名上警',
      candidateRecords: null,
      canRegister: false,
      canCancelRegistration: true,
      canWithdraw: false,
      canAdvance: false,
    });

    const unregisteredViewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 2),
      effectiveSeat: 2,
      isHost: false,
    });
    expect(unregisteredViewModel).toMatchObject({
      canRegister: true,
      canCancelRegistration: false,
      canWithdraw: false,
    });
  });

  it('publishes ordered candidate records after registration closes', () => {
    const gameState = createLocalState({
      sheriffElection: {
        phase: 'candidateSpeech',
        decisionSerial: 2,
        registeredSeats: [1, 0],
        withdrawnSeats: [],
        completedRounds: [],
        speakingStartSeat: 0,
        speakingDirection: 'clockwise',
      },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 2),
      effectiveSeat: 2,
      isHost: false,
    });

    expect(viewModel?.candidateRecords).toEqual({
      registeredSeats: [1, 0],
      withdrawnSeats: [],
      activeCandidateSeats: [1, 0],
    });
    expect(viewModel?.speakingInstruction).toBe('从 1号开始，顺时针发言');
  });

  it('hides open ballot directions while showing progress and the effective player own ballot', () => {
    const gameState = createLocalState({
      sheriffElection: {
        phase: 'firstVote',
        decisionSerial: 3,
        registeredSeats: [0, 1],
        withdrawnSeats: [],
        completedRounds: [],
        candidateSeats: [0, 1],
        eligibleVoterSeats: [2, 3],
        ballots: { 2: 0, 3: 1 },
      },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 2),
      effectiveSeat: 2,
      isHost: false,
    });

    expect(viewModel).toMatchObject({
      voteProgress: { submittedCount: 2, eligibleCount: 2 },
      myBallot: { kind: 'candidate', seat: 0 },
      canVote: true,
      completedRounds: [],
    });
    expect(viewModel?.candidateOptions).toEqual([
      { seat: 0, isSelected: true },
      { seat: 1, isSelected: false },
    ]);
    expect(JSON.stringify(viewModel)).not.toMatch(/Alice|Bob|Chen|Dana/);
  });

  it('gives the Host no advance during voting phases (the countdown closes the round)', () => {
    for (const phase of ['firstVote', 'runoffVote'] as const) {
      const gameState = createLocalState({
        sheriffElection: {
          phase,
          decisionSerial: phase === 'firstVote' ? 3 : 6,
          registeredSeats: [0, 1],
          withdrawnSeats: [],
          completedRounds: [],
          candidateSeats: [0, 1],
          eligibleVoterSeats: [2, 3],
          ballots: { 2: 0 },
        },
      });

      const viewModel = createSheriffElectionViewModel({
        gameState: werewolfSeatView(gameState, 0),
        effectiveSeat: 0,
        isHost: true,
      });

      expect(viewModel).toMatchObject({ phase, canAdvance: false, advanceLabel: null });
    }
  });

  it('publishes every ballot and tally only after a round closes', () => {
    const gameState = createLocalState({
      status: GameStatus.Ended,
      sheriffElection: {
        phase: 'completed',
        decisionSerial: 8,
        registeredSeats: [0, 1],
        withdrawnSeats: [],
        completedRounds: [
          {
            round: 'first',
            candidateSeats: [0, 1],
            eligibleVoterSeats: [2, 3],
            ballots: { 2: 0, 3: null },
            voteCounts: { 0: 1, 1: 0 },
            abstainingSeats: [3],
          },
        ],
      },
      sheriffElectionResult: { kind: 'elected', sheriffSeat: 0 },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 2),
      effectiveSeat: 2,
      isHost: false,
    });

    expect(viewModel?.completedRounds).toEqual([
      {
        key: 'first',
        title: '首轮投票结果',
        perCandidate: [
          { seat: 0, votes: 1, voterSeats: [2] },
          { seat: 1, votes: 0, voterSeats: [] },
        ],
        abstainingSeats: [3],
      },
    ]);
    expect(viewModel?.finalResult).toEqual({ kind: 'elected', sheriffSeat: 0 });
    expect(JSON.stringify(viewModel)).not.toMatch(/Alice|Bob|Chen|Dana/);
  });

  it('presents a closed round tally in seat order without reordering the state record', () => {
    const gameState = createLocalState({
      status: GameStatus.Ended,
      sheriffElection: {
        phase: 'completed',
        decisionSerial: 8,
        registeredSeats: [3, 1],
        withdrawnSeats: [],
        completedRounds: [
          {
            round: 'first',
            candidateSeats: [3, 1],
            eligibleVoterSeats: [0, 2],
            ballots: { 0: 3, 2: 1 },
            voteCounts: { 3: 1, 1: 1 },
            abstainingSeats: [],
          },
        ],
      },
      sheriffElectionResult: { kind: 'noSheriff', reason: 'runoffTie' },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 0),
      effectiveSeat: 0,
      isHost: false,
    });

    expect(viewModel?.completedRounds).toEqual([
      {
        key: 'first',
        title: '首轮投票结果',
        perCandidate: [
          { seat: 1, votes: 1, voterSeats: [2] },
          { seat: 3, votes: 1, voterSeats: [0] },
        ],
        abstainingSeats: [],
      },
    ]);
    expect(gameState.sheriffElection?.completedRounds[0]?.candidateSeats).toEqual([3, 1]);
  });

  it('allows only tied candidates to withdraw during runoff speech', () => {
    const gameState = createLocalState({
      sheriffElection: {
        phase: 'runoffSpeech',
        decisionSerial: 5,
        registeredSeats: [0, 1, 2],
        withdrawnSeats: [],
        completedRounds: [],
        candidateSeats: [0, 2],
        speakingStartSeat: 2,
        speakingDirection: 'counterclockwise',
      },
    });

    const losingCandidate = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 1),
      effectiveSeat: 1,
      isHost: false,
    });
    const tiedCandidate = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 2),
      effectiveSeat: 2,
      isHost: true,
    });

    expect(losingCandidate?.canWithdraw).toBe(false);
    expect(tiedCandidate).toMatchObject({
      phaseDescription: '平票候选人依次发言，发言期间可退水',
      speakingInstruction: '从 3号开始，逆时针发言',
      canWithdraw: true,
      canAdvance: true,
      advanceLabel: '结束发言',
    });
  });

  it('removes withdrawn tied candidates from the active runoff list', () => {
    const gameState = createLocalState({
      sheriffElection: {
        phase: 'runoffSpeech',
        decisionSerial: 5,
        registeredSeats: [0, 1, 2],
        withdrawnSeats: [2],
        completedRounds: [],
        candidateSeats: [0, 2],
        speakingStartSeat: 0,
        speakingDirection: 'clockwise',
      },
    });

    const viewModel = createSheriffElectionViewModel({
      gameState: werewolfSeatView(gameState, 3),
      effectiveSeat: 3,
      isHost: false,
    });

    expect(viewModel?.candidateRecords?.activeCandidateSeats).toEqual([0]);
    expect(viewModel?.speakingInstruction).toBe('从 1号开始，顺时针发言');
  });
});
