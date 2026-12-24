/** Sheriff-election command orchestration over the room's single-flight submit. */

import type {
  GameState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus, sheriffDecisionId } from '@game-judge/game-engine/games/werewolf/public';
import { act, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';

import { useSheriffElection } from '@/games/werewolf/room/day/useSheriffElection';
import { werewolfSeatView } from '@/test-utils/werewolfState';
import { buildWerewolfTestState } from '@/test-utils/werewolfState';

function dayState(sheriffElection: GameState['sheriffElection']): GameState {
  return buildWerewolfTestState({
    status: GameStatus.Day,
    rules: { isSheriffElectionEnabled: true },
    players: {
      0: { seat: 0, role: 'wolf' },
      1: { seat: 1, role: 'seer' },
    },
    roleViewedSeats: [0, 1],
    roster: {
      0: { seat: 0, userId: 'host-1', profile: { displayName: 'Host' } },
      1: { seat: 1, userId: 'user-1', profile: { displayName: 'Player' } },
    },
    lastNightDeaths: [],
    sheriffElection,
  });
}

const REGISTRATION: GameState['sheriffElection'] = {
  phase: 'registration',
  decisionSerial: 1,
  registeredSeats: [],
  withdrawnSeats: [],
  completedRounds: [],
};

const FIRST_VOTE: GameState['sheriffElection'] = {
  phase: 'firstVote',
  decisionSerial: 3,
  registeredSeats: [0],
  withdrawnSeats: [],
  completedRounds: [],
  candidateSeats: [0],
  eligibleVoterSeats: [1],
  ballots: {},
};

function createDeferred() {
  let resolvePromise!: (value: boolean) => void;
  const promise = new Promise<boolean>((resolve) => {
    resolvePromise = resolve;
  });
  return { promise, resolve: resolvePromise };
}

type SubmitMock = Mock<(label: string, command: WerewolfPublicCommand) => Promise<boolean>>;

function submitMock(impl: () => Promise<boolean> = () => Promise.resolve(true)): SubmitMock {
  return vi.fn<(label: string, command: WerewolfPublicCommand) => Promise<boolean>>(impl);
}

function renderElection(gameState: GameState, submit: SubmitMock = submitMock()) {
  const hook = renderHook(() =>
    useSheriffElection({
      gameState: werewolfSeatView(gameState, 0),
      effectiveSeat: 0,
      isHost: true,
      deadlineAt: null,
      submit,
    }),
  );
  return { ...hook, submit };
}

beforeEach(() => vi.clearAllMocks());

describe('useSheriffElection', () => {
  it('returns null when no authoritative election exists', () => {
    const { result } = renderElection(buildWerewolfTestState());
    expect(result.current).toBeNull();
  });

  it('submits each ballot under its own key and settles with the submit', async () => {
    const deferred = createDeferred();
    const submit = submitMock(() => deferred.promise);
    const { result } = renderElection(dayState(FIRST_VOTE), submit);

    let votePromise!: Promise<void>;
    act(() => {
      votePromise = result.current!.vote(0, 'sheriff-vote:0');
    });
    expect(submit).toHaveBeenCalledWith(
      '竞选投票',
      {
        type: 'werewolf.sheriff.vote',
        decisionId: sheriffDecisionId(dayState(FIRST_VOTE)),
        targetSeat: 0,
      },
      { actionKey: 'sheriff-vote:0' },
    );

    deferred.resolve(true);
    await act(async () => votePromise);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('keys each ballot by its target, and its press submits that ballot', async () => {
    const { result, submit } = renderElection(dayState(FIRST_VOTE));
    const candidate = result.current!.voteKey(0);
    const abstain = result.current!.voteKey(null);
    // The key is what the room group draws busy (own) or held (every other key) while it runs.
    expect(candidate).toMatchObject({ key: 'sheriff-vote:0', label: '竞选投票' });
    expect(abstain.label).toBe('弃票');
    expect(abstain.key).not.toBe(candidate.key);
    await act(() => candidate.action());
    expect(submit).toHaveBeenCalledWith(
      '竞选投票',
      {
        type: 'werewolf.sheriff.vote',
        targetSeat: 0,
        decisionId: sheriffDecisionId(dayState(FIRST_VOTE)),
      },
      { actionKey: 'sheriff-vote:0' },
    );
  });

  it('routes each action to its command', async () => {
    const state = dayState(REGISTRATION);
    const { result, submit } = renderElection(state);
    const decisionId = sheriffDecisionId(state);
    await act(() => result.current!.register('sheriff-register'));
    await act(() => result.current!.cancelRegistration('sheriff-cancel-registration'));
    await act(() => result.current!.withdraw('sheriff-withdraw'));
    expect(submit.mock.calls).toEqual([
      [
        '报名上警',
        { type: 'werewolf.sheriff.register', decisionId },
        { actionKey: 'sheriff-register' },
      ],
      [
        '撤回报名',
        { type: 'werewolf.sheriff.cancelRegistration', decisionId },
        { actionKey: 'sheriff-cancel-registration' },
      ],
      [
        '退水',
        { type: 'werewolf.sheriff.withdraw', decisionId },
        { actionKey: 'sheriff-withdraw' },
      ],
    ]);
  });

  it('advances the election and ends it by self-destruct through their commands', async () => {
    const state = dayState({
      phase: 'candidateSpeech',
      decisionSerial: 2,
      registeredSeats: [0],
      withdrawnSeats: [],
      completedRounds: [],
      speakingStartSeat: 0,
      speakingDirection: 'clockwise',
    });
    const { result, submit } = renderElection(state);
    const decisionId = sheriffDecisionId(state);
    await act(() => result.current!.advance('sheriff-advance'));
    await act(() => result.current!.endBySelfDestruct('sheriff-self-destruct'));
    expect(submit.mock.calls).toEqual([
      [
        '推进竞选',
        { type: 'werewolf.sheriff.advance', decisionId },
        { actionKey: 'sheriff-advance' },
      ],
      [
        '自爆结束竞选',
        { type: 'werewolf.sheriff.endBySelfDestruct', decisionId },
        { actionKey: 'sheriff-self-destruct' },
      ],
    ]);
  });

  it('propagates a submit rejection instead of swallowing it', async () => {
    const submit = submitMock(() => Promise.reject(new Error('session closed')));
    const { result } = renderElection(dayState(REGISTRATION), submit);
    await act(async () => {
      await expect(result.current!.register('sheriff-register')).rejects.toThrow('session closed');
    });
    expect(submit).toHaveBeenCalledWith(
      '报名上警',
      { type: 'werewolf.sheriff.register', decisionId: sheriffDecisionId(dayState(REGISTRATION)) },
      { actionKey: 'sheriff-register' },
    );
  });
});
