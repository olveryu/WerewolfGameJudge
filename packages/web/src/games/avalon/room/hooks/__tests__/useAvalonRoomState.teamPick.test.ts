/**
 * Nomination team-pick modal wiring: the leader's bottom buttons only
 * open the modal (preselect / final by the server preselect record),
 * and the modal confirm dispatches one command carrying the team —
 * preselect or propose. The modal selection is local until confirm;
 * there is no server draft: badges and buttons read the preselect
 * record only. States come from the real engine; the session is a
 * fake dispatch.
 */
import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  type AvalonView,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import { createRoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router';

import type { RoomPlayerAction } from '@/features/room/model/RoomAction';
import { avalonReview } from '@/games/avalon/review/avalonReview';
import { avalonViewNightCommand } from '@/test-utils/avalonState';
import { createFakeBgm } from '@/test-utils/fakeBgm';
import { readyRoomKeyPress, roomKeyState } from '@/test-utils/keyGroup';
import { createFakeRoomLink, readyLinkSnapshot, testIdentity } from '@/test-utils/linkSnapshot';
import { rejectedRoomCommand, successfulRoomCommand } from '@/test-utils/roomCommand';
import { showNoticeToast } from '@/utils/alertPresets';

import { useAvalonRoomState } from '../useAvalonRoomState';

const mockAuth = { currentUserId: 'host' };

vi.mock('@/contexts/AuthContext', () => ({
  useAuthContext: () => ({
    user: { id: mockAuth.currentUserId, avatarUrl: null, equippedEffect: null },
  }),
}));

vi.mock('@/features/gacha/queries/useGachaQuery', () => ({
  useGachaStatusQuery: () => ({ data: undefined }),
}));

vi.mock('@/utils/alertPresets', async () => {
  const actual =
    await vi.importActual<typeof import('@/utils/alertPresets')>('@/utils/alertPresets');
  return { ...actual, showErrorToast: vi.fn(), showNoticeToast: vi.fn() };
});

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

const seatUserOf = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

/**
 * Real engine walk into the nominate phase of a 5-player game. The
 * first leader is drawn by the engine, so tests seat the viewer by
 * seatUserOf(state.leaderSeat) instead of assuming the host leads.
 */
function nominateState(): AvalonState {
  let commandNumber = 0;
  let state = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: 1000,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const seatUser = seatUserOf;
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(seat));
  }
  send({ type: 'avalon.game.begin', gameSequence: 1 });
  if (state.isAudioPlaying)
    send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId }, 'host');
  for (const step of ['evilReveal', 'merlinReveal', 'percivalReveal'] as const) {
    if (state.phase.kind !== 'night') break;
    for (const seat of getAvalonNightParticipants(state.roles, step)) {
      send(avalonViewNightCommand(state), seatUser(seat));
    }
    if (state.isAudioPlaying)
      send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId }, 'host');
  }
  if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
  return state;
}

function createFakeSession(authority: AvalonState, userId: string) {
  const state = projectAvalonStateForUser(authority, userId);
  const session = createFakeRoomLink<AvalonView, AvalonPublicCommand>(
    readyLinkSnapshot(testIdentity('avalon', { userId }), createRoomSnapshot(state, 1)),
    async () => successfulRoomCommand(state),
  );
  return { session, dispatch: session.dispatch };
}

function renderRoomState(state: AvalonState) {
  const fake = createFakeSession(state, mockAuth.currentUserId);
  const props = {
    session: fake.session,
    review: avalonReview,
    room: { roomCode: '1234', roomId: 'room-1234' },
    navigation: { navigate: vi.fn() },
    entryController: {
      requestExit: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
    },
    audio: {
      preload: vi.fn(async () => undefined),
      playEffect: vi.fn(async () => undefined),
      stopNarration: vi.fn(),
      ...createFakeBgm(),
      setBgmVolume: vi.fn(),
      setGameAudioVolume: vi.fn(),
    },
  } as unknown as Parameters<typeof useAvalonRoomState>[0];
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = renderHook(() => useAvalonRoomState(props), {
    wrapper: ({ children }: { readonly children: ReactNode }) =>
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(MemoryRouter, null, children),
      ),
  });
  return { ...rendered, dispatch: fake.dispatch, session: fake.session };
}

type RoomStateResult = ReturnType<typeof renderRoomState>['result'];

function findProposeAction(result: RoomStateResult): RoomPlayerAction {
  const bottom = result.current.shellModel.playerActions;
  const action = bottom.actions.find((candidate) => candidate.testID === 'avalon-nominate-submit');
  if (action === undefined) throw new Error('propose action not found');
  return action;
}

function findPreselectAction(result: RoomStateResult): RoomPlayerAction {
  const bottom = result.current.shellModel.playerActions;
  const action = bottom.actions.find(
    (candidate) => candidate.testID === 'avalon-nominate-preselect',
  );
  if (action === undefined) throw new Error('preselect action not found');
  return action;
}

/** Walks a nominate state through a preselect (real engine). */
function preselectState(state: AvalonState): AvalonState {
  if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
  const leader = state.leaderSeat;
  const team = [leader, (leader + 1) % 5];
  let commandNumber = 100;
  let next = state;
  const send = (command: AvalonPublicCommand) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId: seatUserOf(leader) },
      controlledSeat: null,
      nowMs: 1000,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(next, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    next = decision.events.reduce(avalonEngine.evolve, next);
  };
  send({ actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team });
  if (next.phase.kind !== 'nominate') throw new Error('expected nominate phase');
  return next;
}

describe('useAvalonRoomState nomination team pick', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.currentUserId = 'host';
  });

  it('offers an enabled preselect button before any preselect, opening the modal', () => {
    const state = nominateState();
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result } = renderRoomState(state);
    // The full-team gate lives on the modal confirm; the final button
    // does not exist before the preselect echo.
    const preselectAction = findPreselectAction(result);
    expect(roomKeyState(preselectAction).kind).toBe('ready');
    const bottom = result.current.shellModel.playerActions;
    expect(
      bottom.actions.find((candidate) => candidate.testID === 'avalon-nominate-submit'),
    ).toBeUndefined();
    if (roomKeyState(preselectAction).kind !== 'ready')
      throw new Error('preselect action must be enabled');
    const onPress = readyRoomKeyPress(preselectAction);
    act(() => {
      onPress();
    });
    expect(result.current.teamPickModal).toBe('preselect');
  });

  it('opens the final modal from the final button after the preselect echo', () => {
    const state = preselectState(nominateState());
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result } = renderRoomState(state);
    const proposeAction = findProposeAction(result);
    expect(roomKeyState(proposeAction).kind).toBe('ready');
    const bottom = result.current.shellModel.playerActions;
    expect(
      bottom.actions.find((candidate) => candidate.testID === 'avalon-nominate-preselect'),
    ).toBeUndefined();
    if (roomKeyState(proposeAction).kind !== 'ready')
      throw new Error('propose action must be enabled');
    const onPress = readyRoomKeyPress(proposeAction);
    act(() => {
      onPress();
    });

    expect(result.current.teamPickModal).toBe('final');
  });

  it('keeps the task across an unrelated revision but rotates on preselection within the same action', () => {
    const state = nominateState();
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result, session } = renderRoomState(state);
    const task = () => result.current.shellModel.interactionTasks!.find((item) => item.ready)!;
    const initial = task();
    const id = initial.begin();
    expect(id).toBeTruthy();
    const publish = (next: AvalonState, revision: number) =>
      act(() =>
        session.publishRoom(
          createRoomSnapshot(projectAvalonStateForUser(next, mockAuth.currentUserId), revision),
        ),
      );
    publish({ ...state }, 2);
    expect(task().begin()).toBe(id);
    const next = preselectState(state);
    expect(avalonActionId(next)).toBe(avalonActionId(state));
    publish(next, 3);
    expect(initial.isCurrent()).toBe(false);
    expect(task().begin()).not.toBe(id);
  });

  it('drops an old picker and never rebinds its previously displayed confirmation', async () => {
    const state = nominateState();
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result, dispatch, session } = renderRoomState(state);
    act(() => result.current.setTeamPickModal('preselect'));
    const team = [0, 1];
    const old = result.current.teamPickKey('preselect', team);
    const next = { ...state, gameSequence: state.gameSequence + 1 };
    act(() =>
      session.publishRoom(
        createRoomSnapshot(projectAvalonStateForUser(next, mockAuth.currentUserId), 2),
      ),
    );
    expect(result.current.teamPickModal).toBeNull();
    await act(async () => {
      await old.action();
    });
    expect(dispatch).not.toHaveBeenCalled();
    act(() => result.current.setTeamPickModal('preselect'));
    const dismissed = result.current.teamPickKey('preselect', team);
    act(() => result.current.setTeamPickModal(null));
    act(() => result.current.setTeamPickModal('preselect'));
    await act(async () => {
      await dismissed.action();
    });
    expect(dispatch).not.toHaveBeenCalled();
    expect(result.current.teamPickModal).toBe('preselect');
    await act(async () => {
      await result.current.teamPickKey('preselect', team).action();
    });
    expect(dispatch).toHaveBeenLastCalledWith(
      { type: 'avalon.team.preselect', seats: team, actionId: avalonActionId(next) },
      expect.anything(),
    );
  });

  it('preselect confirm dispatches preselect with the team and closes the modal', async () => {
    const state = nominateState();
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result, dispatch } = renderRoomState(state);
    const team: readonly number[] = [state.leaderSeat, (state.leaderSeat + 1) % 5];
    act(() => {
      result.current.setTeamPickModal('preselect');
    });
    await act(async () => {
      await result.current.teamPickKey('preselect', team).action();
    });
    expect(result.current.teamPickModal).toBeNull();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      { actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team },
      expect.objectContaining({ label: '预选队伍', controlledSeat: null }),
    );
  });

  it('final confirm dispatches propose with the team (which may differ from the preselect)', async () => {
    const state = preselectState(nominateState());
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result, dispatch } = renderRoomState(state);
    const team: readonly number[] = [state.leaderSeat, (state.leaderSeat + 2) % 5];
    act(() => {
      result.current.setTeamPickModal('final');
    });
    await act(async () => {
      await result.current.teamPickKey('final', team).action();
    });
    expect(result.current.teamPickModal).toBeNull();
    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(
      { actionId: avalonActionId(state), type: 'avalon.team.propose', seats: team },
      expect.objectContaining({ label: '提交队伍' }),
    );
  });

  it('a rejected team surfaces the failure and keeps the phase', async () => {
    const state = preselectState(nominateState());
    mockAuth.currentUserId = seatUserOf(state.leaderSeat);
    const { result, dispatch } = renderRoomState(state);
    dispatch.mockImplementationOnce(async () =>
      rejectedRoomCommand<AvalonView>('avalon_team_size_invalid:2', 'command:propose'),
    );
    act(() => {
      result.current.setTeamPickModal('final');
    });
    await act(async () => {
      await result.current.teamPickKey('final', [state.leaderSeat]).action();
    });
    expect(showNoticeToast).toHaveBeenCalledWith('提交队伍失败', expect.any(String));
    expect(result.current.teamPickModal).toBeNull();
  });
});
