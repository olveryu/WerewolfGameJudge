import { FIB_MAX_PLAYERS, type FibState } from '@game-judge/game-engine/games/fibking/public';
import { act, renderHook } from '@testing-library/react';

import type { ReadyRoomSubmitOptions } from '@/features/room/controllers/useReadyRoomSession';
import { taskSubmit, useRoomTasks } from '@/features/room/hooks/useRoomTasks';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import { createBotTakeoverCapability } from '@/features/room/model/RoomCapabilities';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { fibReview } from '@/games/fibking/review/fibReview';
import {
  createFibBoardInfoSections,
  createFibHostManagement,
  createFibPlayerActions,
  createFibRoomCapabilities,
  createFibRoomShellModel,
  createFibSeatDataSource,
  getFibProfileTarget,
  getFibSeatTapIntent,
} from '@/games/fibking/room/fibRoomAdapter';
import { dispatchFibkingTestCommand, playFibkingTestRound } from '@/test-utils/fibkingState';
import { hostMoveActions, hostTaskAction, hostTaskBody } from '@/test-utils/hostTask';
import { assertRoomKeyKind, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { expectHostLineFollowsBeginKey } from '@/test-utils/viewingHostLine';
import { TESTIDS } from '@/testids';

import { fibTasks, useFibGuess } from '../hooks/useFibRoomState';

/** The entry the room derives for this state from the real review contribution. */
function reviewEntryFor(state: FibState): RoomReviewEntry | null {
  const availability = fibReview.resolve({
    state,
    viewer: { userId: 'host', isHost: true, seat: 0 },
    roomCode: '4321',
  });
  return availability.kind === 'available' ? { isEnabled: true, onPress: vi.fn() } : null;
}

const callbacks = {
  requestTakeSeat: vi.fn(),
  requestMoveSeat: vi.fn(),
  leaveSeat: vi.fn(),
  kickSeat: vi.fn(),
  clearSeats: vi.fn(),
  fillBots: vi.fn(),
  configureGame: vi.fn(),
  openProfile: vi.fn(),
  takeOverBots: createBotTakeoverCapability(true, vi.fn()),
  shareRoom: vi.fn(),
};

function createLobby(numberOfPlayers = 8): Extract<FibState, { phase: 'lobby' }> {
  return {
    gameType: 'fibking',
    roomCode: '4321',
    hostUserId: 'host',
    phase: 'lobby',
    config: { numberOfPlayers, includesAdultWords: false },
    roster: {
      0: {
        userId: 'host',
        seat: 0,
        profile: { displayName: '房主' },
      },
    },
    usedWords: [],
    pendingRound: null,
    preparationFailure: null,
    round: null,
  };
}

/** Returns the state with explicit bot occupants on the given seats. */
function withBotSeats<T extends FibState>(state: T, seats: readonly number[]): T {
  const roster: Record<number, FibState['roster'][number]> = { ...state.roster };
  for (const seat of seats) roster[seat] = { seat, kind: 'bot' };
  return { ...state, roster };
}

function createOngoing(): Extract<FibState, { phase: 'ongoing' }> {
  return {
    ...withBotSeats(createLobby(4), [1, 2, 3]),
    phase: 'ongoing',
    usedWords: ['山谷'],
    pendingRound: null,
    round: {
      roundId: 'round-1',
      word: '山谷',
      definition: {
        coreMeaning: '两山之间低洼而且狭长的自然地形区域。',
        usageNote: '常用于描述山地之间可供河流或道路穿行的低地。',
      },
      source: 'local',
      roles: { guesserSeat: 1, honestSeat: 2 },
      viewedSeats: [0, 1, 2, 3],
      guesses: [],
    },
  };
}

function createViewing(viewedSeats: readonly number[]): Extract<FibState, { phase: 'viewing' }> {
  const ongoing = createOngoing();
  return { ...ongoing, phase: 'viewing', round: { ...ongoing.round, viewedSeats } };
}

describe('FibKing room adapter', () => {
  beforeEach(() => vi.clearAllMocks());

  it('opens the next host pick only on a new guess and never for another viewer', async () => {
    const state = playFibkingTestRound('ongoing');
    const send = vi
      .fn<
        (
          _label: string,
          _command: { type: string },
          _options: ReadyRoomSubmitOptions,
        ) => Promise<boolean>
      >()
      .mockRejectedValueOnce(new Error('private-target'))
      .mockResolvedValue(true);
    const { result, rerender } = renderHook(
      (current: FibState) => {
        const tasks = useRoomTasks(
          {
            roomCode: '4321',
            roomId: 'room',
            gameType: 'fibking',
            revision: 1,
            viewer: { userId: 'host', seat: 0, isHost: true },
            controlledSeat: null,
            commands: testKeyGroup(),
            connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
          },
          fibTasks(current, 0, true),
        );
        const task = tasks.find((item) => item.entry === 'seat');
        return { tasks, picking: useFibGuess(current, task, taskSubmit(send, tasks)) };
      },
      { initialProps: state },
    );
    if (state.phase !== 'ongoing') throw new Error('expected ongoing');
    const { roundId, roles } = state.round;
    const seat = (roles.honestSeat + 1) % 4;
    const pick = () => result.current.tasks.find((task) => task.ready)!;
    const first = pick();
    const id = first.begin();
    expect(id).toBeTruthy();
    rerender({ ...state });
    expect(pick().begin()).toBe(id);
    act(() => {
      result.current.picking.handleSeatTap(seat);
    });
    const question = result.current.picking.interaction;
    if (question?.kind !== 'confirm' || !question.confirmKey.submit)
      throw new Error('missing guess');
    const confirm = question.confirmKey.submit;
    await act(async () => {
      await confirm.action();
    });
    expect(result.current.picking.interaction?.kind).toBe('confirm');
    await act(async () => {
      await confirm.action();
    });
    expect(result.current.picking.interaction).toBeNull();
    expect(send.mock.calls.map(([, command, options]) => [command, options.taskId])).toEqual(
      Array(2).fill([{ type: 'fibking.round.guess', guessIndex: 0, roundId, seat }, id]),
    );
    const next = dispatchFibkingTestCommand(state, {
      type: 'fibking.round.guess',
      guessIndex: 0,
      roundId,
      seat,
    });
    act(() => {
      result.current.picking.handleSeatTap(roles.honestSeat);
    });
    const oldQuestion = result.current.picking.interaction;
    if (oldQuestion?.kind !== 'confirm' || !oldQuestion.confirmKey.submit)
      throw new Error('missing second target');
    const late = oldQuestion.confirmKey.submit;
    rerender(next);
    expect(result.current.picking.interaction).toBeNull();
    await act(async () => {
      await late.action();
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(first.isCurrent()).toBe(false);
    expect(pick().begin()).not.toBe(id);
    expect(fibTasks(next, 1, false)).toEqual([]);
    rerender(
      dispatchFibkingTestCommand(next, {
        type: 'fibking.round.guess',
        guessIndex: 1,
        roundId,
        seat: roles.honestSeat,
      }),
    );
    expect(result.current.tasks).toEqual([]);
  });

  it('allows room sharing through identity viewing but not during play', () => {
    for (const [state, expected] of [
      [createLobby(), true],
      [createViewing([]), true],
      [createOngoing(), false],
    ] as const) {
      const capabilities = createFibRoomCapabilities({
        state,
        isHost: false,
        mySeat: 0,
        ...callbacks,
      });
      expect(capabilities.canShareRoom.isAllowed).toBe(expected);
    }
  });

  it('gates begin on the viewing checkpoint and offers the scaffold while bots are unmarked', () => {
    const markAllBotsViewed = vi.fn();
    const build = (state: FibState) =>
      createFibHostManagement({
        state,
        capabilities: createFibRoomCapabilities({
          state,
          isHost: true,
          mySeat: 0,
          ...callbacks,
        }),
        startRound: vi.fn(),
        markAllBotsViewed,
        beginRound: vi.fn(),
        revealRound: vi.fn(),
        redrawRound: vi.fn(),

        restartGame: vi.fn(),
      });
    const flowActions = (state: FibState) =>
      build(state)?.actions.filter((action) =>
        ['start-game', 'mark-bots-viewed'].includes(action.key),
      ) ?? [];

    const pending = flowActions(createViewing([0]));
    expect(build(createViewing([])).pendingActionKeys).toEqual([]);
    expect(build(createViewing([0])).pendingActionKeys).toEqual(['start-game']);
    expect(pending.map((action) => action.key)).toEqual(['start-game', 'mark-bots-viewed']);
    expect(pending[0]).toEqual(
      expect.objectContaining({
        label: '开始游戏',
        press: { kind: 'blocked', reason: '1/4 位玩家已查看身份，等待剩余玩家' },
      }),
    );
    expect(pending[1]).toEqual(expect.objectContaining({ label: '标记机器人已查看' }));

    const ready = flowActions(createViewing([0, 1, 2, 3]));
    expect(ready.map((action) => action.key)).toEqual(['start-game']);
    expect(ready[0]).toMatchObject({ label: '开始游戏', press: { kind: 'submit' } });
  });

  it('tracks identity pending for the controlled seat, not the host or spectator', () => {
    const state = createViewing([0, 2]);
    const make = (viewerSeat: number | null) =>
      createFibPlayerActions({
        state,
        isHost: true,
        viewerSeat,
        openIdentity: vi.fn(),
        review: null,
      }).actions[0];
    expect(make(1)?.standing).toBe('awaited');
    expect(make(2)?.standing).toBe('available');
    expect(make(null)?.standing).toBe('available');
  });

  it('draws the in-flight key busy and holds every other host command', () => {
    const build = (state: FibState) =>
      createFibHostManagement({
        state,
        capabilities: createFibRoomCapabilities({
          state,
          isHost: true,
          mySeat: 0,
          ...callbacks,
        }),
        startRound: vi.fn(),
        markAllBotsViewed: vi.fn(),
        beginRound: vi.fn(),
        revealRound: vi.fn(),
        redrawRound: vi.fn(),

        restartGame: vi.fn(),
      });

    // Full lobby, its own deal in flight: busy (the room IS full — the flight holds it, not seats).
    const fullLobby = withBotSeats(createLobby(4), [1, 2, 3]);
    const lobbyStart = build(fullLobby)?.actions.find((action) => action.key === 'assign-roles');
    expect(lobbyStart?.label).toBe('分配角色');
    expect(roomKeyState(lobbyStart, { inFlight: true, pendingKey: 'assign-roles' })).toEqual({
      kind: 'busy',
    });

    // Ongoing, restart in flight: restart busy, the other round commands held with the reason.
    const ongoingActions = build(createOngoing())?.actions ?? [];
    expect(ongoingActions.map((action) => action.key)).toEqual([
      'reveal-round',
      'redraw-round',
      'restart',
    ]);
    expect(
      ongoingActions.map((action) =>
        roomKeyState(action, { inFlight: true, pendingKey: 'restart' }),
      ),
    ).toEqual([
      { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
      { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
      { kind: 'busy' },
    ]);
  });

  it('derives shared lobby operations without a Fib-specific header implementation', () => {
    const state = createLobby();
    const capabilities = createFibRoomCapabilities({
      state,
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });

    expect(capabilities.canMoveSeat.isAllowed).toBe(true);
    expect(capabilities.canLeaveSeat.isAllowed).toBe(true);
    expect(capabilities.canKickSeat.isAllowed).toBe(true);
    expect(capabilities.canClearSeats.isAllowed).toBe(true);
    expect(capabilities.canFillBots.isAllowed).toBe(true);
    expect(capabilities.canConfigureGame.isAllowed).toBe(true);
    expect(capabilities.canShareRoom.isAllowed).toBe(true);
    // 接管无阶段条件：大厅里房主也可接管机器人（用户裁决）。
    expect(capabilities.canTakeOverBots.isAllowed).toBe(true);
  });

  it('executes profile leave and kick directly through the shared capabilities', () => {
    const capabilities = createFibRoomCapabilities({
      state: createLobby(),
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });
    if (!capabilities.canLeaveSeat.isAllowed || !capabilities.canKickSeat.isAllowed) {
      throw new Error('Expected FibKing profile seat operations to be executable');
    }

    capabilities.canLeaveSeat.execute();
    capabilities.canKickSeat.execute(2);

    expect(callbacks.leaveSeat).toHaveBeenCalledTimes(1);
    expect(callbacks.kickSeat).toHaveBeenCalledWith(2);
  });

  it('locks seat mutation during a round while retaining profile and bot-control capabilities', () => {
    const capabilities = createFibRoomCapabilities({
      state: createOngoing(),
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });

    expect(capabilities.canTakeSeat.isAllowed).toBe(false);
    expect(capabilities.canMoveSeat.isAllowed).toBe(false);
    expect(capabilities.canLeaveSeat.isAllowed).toBe(false);
    expect(capabilities.canKickSeat.isAllowed).toBe(false);
    expect(capabilities.canClearSeats.isAllowed).toBe(false);
    expect(capabilities.canFillBots.isAllowed).toBe(false);
    expect(capabilities.canConfigureGame.isAllowed).toBe(false);
    expect(capabilities.canShareRoom.isAllowed).toBe(false);
    expect(capabilities.canViewProfiles.isAllowed).toBe(true);
    expect(capabilities.canTakeOverBots.isAllowed).toBe(true);
  });

  it('projects sparse human seats and bot seats at the product maximum', () => {
    const state = withBotSeats(
      createLobby(FIB_MAX_PLAYERS),
      Array.from({ length: FIB_MAX_PLAYERS - 1 }, (_, index) => index + 1),
    ) satisfies FibState;
    const source = createFibSeatDataSource({
      state,
      revision: 7,
      myUserId: 'host',
      controlledSeat: FIB_MAX_PLAYERS - 1,
    });

    expect(source.count).toBe(FIB_MAX_PLAYERS);
    expect(source.getSeat(0)).toMatchObject({
      player: { occupant: { kind: 'human', userId: 'host' } },
      isSelf: true,
    });
    expect(source.getSeat(FIB_MAX_PLAYERS - 1)).toMatchObject({
      player: { occupant: { kind: 'bot', seat: FIB_MAX_PLAYERS - 1 } },
      highlight: 'controlled',
    });
    // Exactly one human is seated; every other seat is an explicit bot.
    expect(
      Object.values(state.roster).filter((occupant) => occupant != null && 'userId' in occupant),
    ).toHaveLength(1);
  });

  it('shows the viewed badge per seat only during the viewing stage (B-1)', () => {
    const viewingSource = createFibSeatDataSource({
      state: createViewing([0, 2]),
      revision: 1,
      myUserId: 'host',
      controlledSeat: null,
    });
    expect(viewingSource.getSeat(0).showReadyBadge).toBe(true);
    expect(viewingSource.getSeat(1).showReadyBadge).toBe(false);
    expect(viewingSource.getSeat(2).showReadyBadge).toBe(true);
    expect(viewingSource.getSeat(3).showReadyBadge).toBe(false);

    // The record survives into ongoing, but the badge belongs to the
    // viewing stage only.
    const ongoingSource = createFibSeatDataSource({
      state: createOngoing(),
      revision: 2,
      myUserId: 'host',
      controlledSeat: null,
    });
    expect(ongoingSource.getSeat(0).showReadyBadge).toBe(false);
  });

  it('reveals only the public guesser label during play and every role after reveal', () => {
    const ongoing = createOngoing();
    const ongoingSource = createFibSeatDataSource({
      state: ongoing,
      revision: 1,
      myUserId: 'host',
      controlledSeat: null,
    });
    expect(ongoingSource.getSeat(1).secondaryLabel).toBe('大聪明');
    expect(ongoingSource.getSeat(2).secondaryLabel).toBeNull();
    expect(ongoingSource.getSeat(3).secondaryLabel).toBeNull();

    const ended = { ...ongoing, phase: 'ended' as const };
    const endedSource = createFibSeatDataSource({
      state: ended,
      revision: 2,
      myUserId: 'host',
      controlledSeat: null,
    });
    expect(endedSource.getSeat(1).secondaryLabel).toBe('大聪明');
    expect(endedSource.getSeat(2).secondaryLabel).toBe('老实人');
    expect(endedSource.getSeat(3).secondaryLabel).toBe('瞎掰王');
  });

  it('represents bot seats as the same shared profile target kind used by the room shell', () => {
    const ongoing = createOngoing();
    expect(getFibProfileTarget(ongoing, 0)).toEqual({
      seat: 0,
      occupant: { kind: 'human', userId: 'host' },
      rosterName: '房主',
    });
    expect(getFibProfileTarget(ongoing, 3)).toEqual({
      seat: 3,
      occupant: { kind: 'bot', seat: 3 },
      rosterName: '机器人4号',
    });
  });

  it('projects a kicked bot seat as empty without changing other bot seats', () => {
    const state = withBotSeats(createLobby(4), [1, 3]) satisfies FibState;
    const source = createFibSeatDataSource({
      state,
      revision: 2,
      myUserId: 'host',
      controlledSeat: null,
    });

    expect(getFibProfileTarget(state, 2)).toBeNull();
    expect(source.getSeat(2).player).toBeNull();
    expect(source.getSeat(3).player).toMatchObject({ occupant: { kind: 'bot', seat: 3 } });
  });

  it('routes a lobby bot seat through the shared profile intent', () => {
    const lobby = withBotSeats(createLobby(4), [1, 2, 3]) satisfies FibState;

    expect(getFibSeatTapIntent({ state: lobby, seat: 2, currentSeat: null })).toEqual({
      kind: 'profile',
      target: {
        seat: 2,
        occupant: { kind: 'bot', seat: 2 },
        rosterName: '机器人3号',
      },
    });
  });

  it('routes a genuinely empty lobby seat through the shared take intent', () => {
    expect(getFibSeatTapIntent({ state: createLobby(4), seat: 2, currentSeat: null })).toEqual({
      kind: 'take',
      seat: 2,
    });
  });

  it('stands the result in the identity cell beside the review once the answer is out, for the host too', () => {
    const ended = { ...createOngoing(), phase: 'ended' as const };
    const review = reviewEntryFor(ended);
    // 用户 2026-12-05 19:46 U4: the result is the ended round's identity card.
    const viewResult = {
      label: '查看结果',
      testID: TESTIDS.fibViewResultButton,
      slot: { kind: 'identity', label: '查看结果' },
      press: { kind: 'open' },
    };
    for (const viewer of [
      { isHost: false, viewerSeat: 1 },
      { isHost: false, viewerSeat: null },
    ]) {
      const actions = createFibPlayerActions({
        state: ended,
        ...viewer,
        openIdentity: vi.fn(),
        review,
      });
      expect(actions.actions).toMatchObject([
        { ...viewResult },
        {
          key: 'review',
          label: '本局复盘',
          audience: 'anyone',
          category: 'resource',
          testID: TESTIDS.roomReviewOpenButton,
          press: { kind: 'open' },
        },
      ]);
    }
    const hostActions = createFibPlayerActions({
      state: ended,
      isHost: true,
      viewerSeat: 0,
      openIdentity: vi.fn(),
      review,
    });
    // The host reads the review from the lookup bar like everyone else (design A23).
    expect(hostActions.actions).toHaveLength(2);
    expect(hostActions.actions[0]).toMatchObject(viewResult);
    expect(hostActions.actions[1]).toMatchObject({ key: 'review', slot: { kind: 'review' } });
    expect(() =>
      createFibPlayerActions({
        state: ended,
        isHost: false,
        viewerSeat: 1,
        openIdentity: vi.fn(),
        review: null,
      }),
    ).toThrow('Review entry missing in a phase that shows the review');
  });

  it('derives discoverable Host management tasks from Fib phases', async () => {
    const startRound = vi.fn();
    const revealRound = vi.fn();
    const redrawRound = vi.fn();
    const restartGame = vi.fn();
    const lobby = createLobby();
    const lobbyCapabilities = createFibRoomCapabilities({
      state: lobby,
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });
    const lobbyManagement = createFibHostManagement({
      state: lobby,
      capabilities: lobbyCapabilities,
      startRound,
      markAllBotsViewed: vi.fn(),
      beginRound: vi.fn(),
      revealRound,
      redrawRound,
      restartGame,
    });

    expect(lobbyManagement?.actions).toMatchObject([
      {
        label: '分配角色',
        press: { kind: 'blocked', reason: '座位尚未坐满（还差 7 人）' },
      },
      { label: '房间设置', press: { kind: 'open' } },
      { label: '填充机器人', press: { kind: 'submit' } },
      { label: '清空座位', press: { kind: 'submit' } },
    ]);
    const startAction = lobbyManagement?.actions[0];
    assertRoomKeyKind(startAction, 'blocked');
    expect(lobbyManagement.task).toMatchObject({
      kind: 'moves',
      moves: [{ actionKey: 'assign-roles', standing: 'awaited' }],
    });

    const ongoing = createOngoing();
    const ongoingCapabilities = createFibRoomCapabilities({
      state: ongoing,
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });
    const ongoingManagement = createFibHostManagement({
      state: ongoing,
      capabilities: ongoingCapabilities,
      startRound,
      markAllBotsViewed: vi.fn(),
      beginRound: vi.fn(),
      revealRound,
      redrawRound,
      restartGame,
    });
    const ongoingActions = ongoingManagement?.actions;
    expect(ongoingActions).toMatchObject([
      { label: '公布答案', press: { kind: 'submit' } },
      { label: '重新抽词', press: { kind: 'submit' } },
      { label: '重新开始', category: 'danger', press: { kind: 'submit' } },
    ]);
    const revealAction = ongoingActions?.[0];
    const redrawAction = ongoingActions?.[1];
    const abandonAction = ongoingActions?.[2];
    if (
      roomKeyState(revealAction)?.kind !== 'ready' ||
      roomKeyState(redrawAction)?.kind !== 'ready' ||
      roomKeyState(abandonAction)?.kind !== 'ready'
    ) {
      throw new Error('Expected enabled ongoing Fib Host actions');
    }
    pressRoomKey(revealAction);
    pressRoomKey(redrawAction);
    pressRoomKey(abandonAction);
    expect(revealRound).toHaveBeenCalledTimes(1);
    expect(revealRound).toHaveBeenCalledWith('reveal-round');
    expect(redrawRound).toHaveBeenCalledTimes(1);
    expect(redrawRound).toHaveBeenCalledWith('redraw-round');
    expect(restartGame).toHaveBeenCalledTimes(1);
    expect(restartGame).toHaveBeenCalledWith('restart');
    expect(revealAction.confirmation).toMatchObject({ title: '公布答案？' });
    expect(redrawAction.confirmation).toMatchObject({ title: '重新抽词？' });
    expect(abandonAction.confirmation?.facts).toContainEqual(['结算', '不结算完成奖励。']);

    const ended = { ...ongoing, phase: 'ended' as const };
    const endedCapabilities = createFibRoomCapabilities({
      state: ended,
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });
    const endedManagement = createFibHostManagement({
      state: ended,
      capabilities: endedCapabilities,
      startRound,
      markAllBotsViewed: vi.fn(),
      beginRound: vi.fn(),
      revealRound,
      redrawRound,
      restartGame,
    });
    expect(endedManagement.actions.map((action) => action.key)).toEqual(['restart']);
    expect(endedManagement.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'restart', standing: 'available' }],
    });
    const endAction = endedManagement?.actions.find((action) => action.key === 'restart');
    assertRoomKeyKind(endAction, 'ready');
    expect(endAction.confirmation?.facts).toContainEqual(['结算', '本局已结算，奖励不会撤销。']);
    expect(endAction.confirmation?.body).toContain('可能无法查看复盘');
    pressRoomKey(endAction);
    expect(restartGame).toHaveBeenCalledTimes(2);
  });

  it('keeps Fib player actions limited to the current player', () => {
    const openIdentity = vi.fn();
    const common = {
      isHost: true,
      viewerSeat: 0,
      openIdentity,
      review: null,
    };

    const lobby = createFibPlayerActions({ state: createLobby(), ...common });
    expect(lobby.actions).toEqual([]);

    const ongoing = createOngoing();
    const ongoingActions = createFibPlayerActions({ state: ongoing, ...common });
    expect(ongoingActions.actions).toMatchObject([
      {
        label: '查看身份',
        slot: { kind: 'identity' },
        testID: TESTIDS.roomViewIdentityButton,
        press: { kind: 'open' },
      },
    ]);
    const identityAction = ongoingActions.actions[0];
    assertRoomKeyKind(identityAction, 'ready');
    pressRoomKey(identityAction);
    expect(openIdentity).toHaveBeenCalledTimes(1);
  });

  it('offers recovery actions after preparation fails', async () => {
    const startRound = vi.fn();
    const restartGame = vi.fn();
    const failed: FibState = {
      ...withBotSeats(createLobby(4), [1, 2, 3]),
      phase: 'preparationFailed',
      pendingRound: null,
      preparationFailure: {
        roundId: 'round-1',
        requestedAt: 1,
        failedAt: 8_001,
        failureCode: 'selectionFailed',
      },
      round: null,
    };
    const common = {
      viewerSeat: null,
      openIdentity: vi.fn(),
      review: null,
    };

    const capabilities = createFibRoomCapabilities({
      state: failed,
      isHost: true,
      mySeat: 0,
      ...callbacks,
    });
    const hostManagement = createFibHostManagement({
      state: failed,
      capabilities,
      startRound,
      markAllBotsViewed: vi.fn(),
      beginRound: vi.fn(),
      restartGame,
      revealRound: vi.fn(),
      redrawRound: vi.fn(),
    });
    expect(hostManagement?.actions).toMatchObject([
      { label: '重新准备', press: { kind: 'submit' } },
      { label: '重新开始', category: 'danger', press: { kind: 'submit' } },
    ]);
    const retryAction = hostManagement?.actions[0];
    const returnLobbyAction = hostManagement?.actions[1];
    if (
      roomKeyState(retryAction)?.kind !== 'ready' ||
      roomKeyState(returnLobbyAction)?.kind !== 'ready'
    ) {
      throw new Error('Expected enabled Fib preparation recovery actions');
    }
    pressRoomKey(retryAction);
    pressRoomKey(returnLobbyAction);
    expect(startRound).toHaveBeenCalledTimes(1);
    expect(startRound).toHaveBeenCalledWith('retry-preparation');
    expect(returnLobbyAction.confirmation).toMatchObject({ tone: 'danger' });
    expect(restartGame).toHaveBeenCalledTimes(1);
    expect(restartGame).toHaveBeenCalledWith('restart');

    const playerActions = createFibPlayerActions({ state: failed, isHost: false, ...common });
    expect(playerActions.actions).toEqual([]);
    expect(playerActions.message).toBe('词语准备失败，等待房主重新准备');
  });

  it('does not expose host progression actions to a non-host', () => {
    const openIdentity = vi.fn();

    const lobby = createFibPlayerActions({
      state: createLobby(),
      isHost: false,
      viewerSeat: null,
      openIdentity,
      review: null,
    });
    expect(lobby.actions).toEqual([]);
    expect(lobby.message).toBeNull();

    const ongoingPlayer = createFibPlayerActions({
      state: createOngoing(),
      isHost: false,
      viewerSeat: 0,
      openIdentity,
      review: null,
    });
    expect(ongoingPlayer.actions).toMatchObject([
      {
        label: '查看身份',
        slot: { kind: 'identity' },
        testID: TESTIDS.roomViewIdentityButton,
        press: { kind: 'open' },
      },
    ]);

    const ongoingSpectator = createFibPlayerActions({
      state: createOngoing(),
      isHost: false,
      viewerSeat: null,
      openIdentity,
      review: null,
    });
    expect(ongoingSpectator.actions).toMatchObject([
      {
        label: '查看题目',
        slot: { kind: 'identity' },
        testID: TESTIDS.roomViewIdentityButton,
        press: { kind: 'open' },
      },
    ]);
  });
});

describe('createFibHostManagement task body', () => {
  beforeEach(() => vi.clearAllMocks());

  const build = (state: FibState) =>
    createFibHostManagement({
      state,
      capabilities: createFibRoomCapabilities({ state, isHost: true, mySeat: 0, ...callbacks }),
      startRound: vi.fn(),
      markAllBotsViewed: vi.fn(),
      beginRound: vi.fn(),
      revealRound: vi.fn(),
      redrawRound: vi.fn(),
      restartGame: vi.fn(),
    });

  it('blocks the round start in a non-full lobby', () => {
    const step = hostTaskAction(build(createLobby(4)));
    expect(step).toMatchObject({ key: 'assign-roles', label: '分配角色' });
    if (step === null) throw new Error('expected an action task body');
    expect(roomKeyState(step)).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 3 人）',
    });
  });

  it('offers the round start once every seat is taken', () => {
    const step = hostTaskAction(build(withBotSeats(createLobby(4), [1, 2, 3])));
    expect(step).toMatchObject({ key: 'assign-roles', label: '分配角色' });
    assertRoomKeyKind(step, 'ready');
  });

  it('blocks game start until every seat has viewed, then offers it', () => {
    const blocked = hostTaskAction(build(createViewing([0])));
    expect(blocked).toMatchObject({ key: 'start-game', label: '开始游戏' });
    if (blocked === null) throw new Error('expected an action task body');
    expect(roomKeyState(blocked)).toEqual({
      kind: 'blocked',
      reason: '1/4 位玩家已查看身份，等待剩余玩家',
    });

    const ready = hostTaskAction(build(createViewing([0, 1, 2, 3])));
    assertRoomKeyKind(ready, 'ready');
  });

  it('offers re-preparation directly after a failed preparation', () => {
    const failed: FibState = {
      ...withBotSeats(createLobby(4), [1, 2, 3]),
      phase: 'preparationFailed',
      pendingRound: null,
      preparationFailure: {
        roundId: 'round-1',
        requestedAt: 1,
        failedAt: 8_001,
        failureCode: 'selectionFailed',
      },
      round: null,
    };
    const model = build(failed);
    expect(model.pendingActionKeys).toEqual([]);
    expect(model.hasPendingDecision).toBe(true);
    const step = hostTaskAction(model);
    expect(step).toMatchObject({ key: 'retry-preparation', label: '重新准备' });
    assertRoomKeyKind(step, 'ready');
  });

  it('sends the host to the seat board for the guess, with the reveal as the way out', () => {
    const model = build(createOngoing());
    expect(model.pendingActionKeys).toEqual([]);
    expect(hostTaskBody(model)).toMatchObject({
      kind: 'message',
      text: '点座位选择大聪明指认的玩家',
      escape: { key: 'reveal-round', label: '公布答案' },
    });
  });

  it('closes an ended round on an available restart; the review is a lookup, not a move', () => {
    const model = build({ ...createOngoing(), phase: 'ended' });
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: 'restart', standing: 'available' }],
    });
    const body = hostTaskBody(model);
    if (body?.kind !== 'moves') throw new Error('expected a moves task body');
    expect(hostMoveActions(body).map((action) => action.label)).toEqual(['重新开始']);
  });
});

describe('createFibBoardInfoSections', () => {
  it('builds the guesser / honest / fibber sections with fibber count N-2', () => {
    const sections = createFibBoardInfoSections(4);
    expect(sections.map((section) => section.items[0].displayName)).toEqual([
      '大聪明',
      '老实人',
      '瞎掰王',
    ]);
    expect(sections.map((section) => section.items[0]?.count)).toEqual([1, 1, 2]);
    expect(createFibBoardInfoSections(6)[2]?.items[0]?.count).toBe(4);
  });
});

describe('createFibRoomShellModel', () => {
  it('assembles the shell from the hook projections (AU-01 characterization)', () => {
    const state = createLobby(4);
    const capabilities = createFibRoomCapabilities({
      state,
      isHost: true,
      mySeat: null,
      ...callbacks,
    });
    const seatSource = createFibSeatDataSource({
      state,
      revision: 1,
      myUserId: 'host',
      controlledSeat: null,
    });
    const share = {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    };
    const playerActions = {
      message: null,
      progress: null,
      actions: [],
      group: null,
    };
    const connection = {
      status: { kind: 'live' as const },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    };
    const onBack = vi.fn();
    const onSeatPress = vi.fn();
    const model = createFibRoomShellModel({
      roomCode: '1234',
      commands: testKeyGroup(),
      viewer: { userId: 'host', isHost: true, seat: 0 },
      capabilities,
      onBack,
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: { normalPacks: 3, goldenPacks: 2 },
      onUserActionPress: vi.fn(),
      connection,
      state,
      seatSource,
      seatsVisuallyDisabled: true,
      onSeatPress,
      onBotSeatLongPress: null,
      seatConfirmation: null,
      profile: null,
      share,
      playerActions,
      buildHostManagement: () => null,
      controlledSeat: null,
    });
    expect(model.roomCode).toBe('1234');
    expect(model.capabilities).toBe(capabilities);
    expect(model.header.back).toEqual({ onClick: onBack });
    expect(model.header.userAction?.packCount).toBe(5);
    expect(model.connection).toBe(connection);
    expect(model.seats).toEqual({
      source: seatSource,
      emptySeatAction: 'move',
      visuallyDisabled: true,
      onSeatPress,
      onBotSeatLongPress: null,
    });
    expect(model.share).toBe(share);
    expect(model.playerActions).toBe(playerActions);
    expect(model.hostManagement).toBeNull();
    expect(model.controlledSeat).toBeNull();
    // The shell phase anchor carries the FibState phase verbatim.
    expect(model.phase).toBe('lobby');
  });

  it('exposes the ongoing phase on the shell model', () => {
    const state = createOngoing();
    const model = createFibRoomShellModel({
      roomCode: '1234',
      commands: testKeyGroup(),
      viewer: { userId: 'host', isHost: true, seat: 0 },
      capabilities: createFibRoomCapabilities({ state, isHost: true, mySeat: null, ...callbacks }),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' as const },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state,
      seatSource: createFibSeatDataSource({
        state,
        revision: 1,
        myUserId: 'host',
        controlledSeat: null,
      }),
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: null,
      seatConfirmation: null,
      profile: null,
      share: {
        isVisible: false,
        roomCode: '1234',
        roomUrl: 'https://example.test/1234',
        open: vi.fn(),
        close: vi.fn(),
        copyLink: vi.fn(async () => undefined),
        shareImage: vi.fn(async () => undefined),
      },
      playerActions: {
        message: null,
        progress: null,
        actions: [],
        group: null,
      },
      buildHostManagement: () => null,
      controlledSeat: null,
    });
    expect(model.phase).toBe('ongoing');
  });

  it('waits on every seat exactly while the begin key is blocked, naming what it counts', () => {
    // Seat 7 holds a stale record outside the participant set: neither the gate nor the line may count it.
    const points = [[0], [0, 1], [0, 1, 7], [0, 1, 2, 7], [0, 1, 2, 3]].map((viewedSeats) => {
      const state = createViewing(viewedSeats);
      const { actions } = createFibHostManagement({
        state,
        capabilities: createFibRoomCapabilities({ state, isHost: true, mySeat: 0, ...callbacks }),
        startRound: vi.fn(),
        markAllBotsViewed: vi.fn(),
        beginRound: vi.fn(),
        revealRound: vi.fn(),
        redrawRound: vi.fn(),
        restartGame: vi.fn(),
      });
      const begin = actions.find((action) => action.key === HOST_ACTION_KEYS.startGame);
      if (begin === undefined) throw new Error('Missing begin action');
      const botMark = actions.find((action) => action.key === HOST_ACTION_KEYS.markBotsViewed);
      const { message } = createFibPlayerActions({
        state,
        isHost: true,
        viewerSeat: 0,
        openIdentity: vi.fn(),
        review: null,
      });
      return { hostLine: message, begin, botMark };
    });
    const viewedNoun = expectHostLineFollowsBeginKey(points, { botMark: 'shown' });
    expect(points.at(-1)?.begin.confirmation?.body).toMatch(
      new RegExp(`^全员已查看${viewedNoun}，`),
    );
  });
});
