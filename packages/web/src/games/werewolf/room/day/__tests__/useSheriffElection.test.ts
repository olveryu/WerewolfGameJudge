/** Sheriff-election command orchestration over the room's single-flight submit. */

import type {
  GameState,
  WerewolfPublicCommand,
} from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';
import { act, renderHook } from '@testing-library/react';
import type { Mock } from 'vitest';

import type { RoomCommandFlight } from '@/features/room/model/hostManagementActions';
import { useSheriffElection } from '@/games/werewolf/room/day/useSheriffElection';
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
  registeredSeats: [],
  withdrawnSeats: [],
  completedRounds: [],
};

const FIRST_VOTE: GameState['sheriffElection'] = {
  phase: 'firstVote',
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

const IDLE_FLIGHT: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };

function renderElection(
  gameState: GameState,
  submit: SubmitMock = submitMock(),
  flight: RoomCommandFlight = IDLE_FLIGHT,
) {
  const hook = renderHook(() =>
    useSheriffElection({
      gameState,
      effectiveSeat: 0,
      isHost: true,
      remainingSeconds: null,
      submit,
      flight,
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
        targetSeat: 0,
      },
      { actionKey: 'sheriff-vote:0' },
    );

    deferred.resolve(true);
    await act(async () => votePromise);
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('reads the room flight for its ballots: own vote busy, every other ballot held', () => {
    const { result } = renderElection(dayState(FIRST_VOTE), submitMock(), {
      isSubmitting: true,
      pendingActionKey: 'sheriff-vote:0',
    });
    expect(result.current!.flight).toEqual({
      isSubmitting: true,
      pendingActionKey: 'sheriff-vote:0',
    });
    expect(result.current!.voteKey(0)).toMatchObject({ loading: true, disabled: false });
    expect(result.current!.voteKey(null)).toMatchObject({ loading: false, disabled: true });
  });

  it('holds every ballot while a non-election room command is in flight', () => {
    const { result } = renderElection(dayState(FIRST_VOTE), submitMock(), {
      isSubmitting: true,
      pendingActionKey: 'restart',
    });
    expect(result.current!.voteKey(0)).toMatchObject({ loading: false, disabled: true });
    expect(result.current!.voteKey(null)).toMatchObject({ loading: false, disabled: true });
  });

  it('routes each action to its command', async () => {
    const { result, submit } = renderElection(dayState(REGISTRATION));
    await act(() => result.current!.register('sheriff-register'));
    await act(() => result.current!.cancelRegistration('sheriff-cancel-registration'));
    await act(() => result.current!.withdraw('sheriff-withdraw'));
    expect(submit.mock.calls).toEqual([
      ['报名上警', { type: 'werewolf.sheriff.register' }, { actionKey: 'sheriff-register' }],
      [
        '撤回报名',
        { type: 'werewolf.sheriff.cancelRegistration' },
        { actionKey: 'sheriff-cancel-registration' },
      ],
      ['退水', { type: 'werewolf.sheriff.withdraw' }, { actionKey: 'sheriff-withdraw' }],
    ]);
  });

  it('advances the election and ends it by self-destruct through their commands', async () => {
    const { result, submit } = renderElection(
      dayState({
        phase: 'candidateSpeech',
        registeredSeats: [0],
        withdrawnSeats: [],
        completedRounds: [],
        speakingStartSeat: 0,
        speakingDirection: 'clockwise',
      }),
    );
    await act(() => result.current!.advance('sheriff-advance'));
    await act(() => result.current!.endBySelfDestruct('sheriff-self-destruct'));
    expect(submit.mock.calls).toEqual([
      ['推进竞选', { type: 'werewolf.sheriff.advance' }, { actionKey: 'sheriff-advance' }],
      [
        '自爆结束竞选',
        { type: 'werewolf.sheriff.endBySelfDestruct' },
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
      { type: 'werewolf.sheriff.register' },
      { actionKey: 'sheriff-register' },
    );
  });
});
