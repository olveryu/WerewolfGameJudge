/**
 * createDrawGuessRoomShellModel characterization (AU-01): the assembled
 * model is pinned field by field from a real engine lobby state; the
 * ended panel offers the shared review to seats and spectators; the host
 * reaches it through the task card only.
 */
import {
  DEFAULT_DRAWGUESS_CONFIG,
  type DrawGuessCommand,
  drawGuessEngine,
  type DrawGuessState,
  projectDrawGuessStateForUser,
} from '@game-judge/game-engine/games/drawguess/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewer } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { playDrawGuessTestGame } from '@/test-utils/drawguessState';
import { assertRoomKeyKind, readyRoomKeyPress, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { createDrawGuessRoomShellModel } from '../drawGuessRoomAdapter';

type CommandContext = Parameters<typeof drawGuessEngine.decide>[2];

function lobbyState(withBots: boolean): DrawGuessState {
  let commandNumber = 0;
  let state: DrawGuessState = drawGuessEngine.createInitialState(
    { ...DEFAULT_DRAWGUESS_CONFIG, numberOfPlayers: 4 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: DrawGuessCommand, userId = 'host') => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: 1000,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = drawGuessEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(drawGuessEngine.evolve, state);
  };
  send({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
  if (withBots) send({ type: 'room.seat.fillBots' });
  return state;
}

function capabilities(): RoomCapabilities {
  return {
    ...createRoomSetupCapabilities({
      isSetup: true,
      isHost: true,
      mySeat: 0,
      supportsBots: true,
      hasOccupiedSeats: true,
      isRoomFull: false,
      requestTakeSeat: vi.fn(),
      requestMoveSeat: vi.fn(),
      leaveSeat: vi.fn(),
      kickSeat: vi.fn(),
      clearSeats: vi.fn(),
      fillBots: vi.fn(),
      configureGame: vi.fn(),
      shareRoom: vi.fn(),
    }),
    canViewProfiles: { isAllowed: true, execute: vi.fn() },
    canTakeOverBots: createBotTakeoverCapability(true, vi.fn()),
  };
}

const seatController: RoomSeatController = {
  pendingAction: null,
  isSubmitting: false,
  requestTakeSeat: vi.fn(),
  requestMoveSeat: vi.fn(),
  confirm: vi.fn(async () => undefined),
  cancel: vi.fn(),
};

const share = {
  isVisible: false,
  roomCode: '1234',
  roomUrl: 'https://example.test/1234',
  open: vi.fn(),
  close: vi.fn(),
  copyLink: vi.fn(async () => undefined),
  shareImage: vi.fn(async () => undefined),
};

/** Host plus bots, host draws first (seat 0); stops on the drawing or the round end. */
function playFirstTurn(target: 'drawing' | 'roundEnd'): DrawGuessState {
  let commandNumber = 0;
  const dispatch = (
    current: DrawGuessState,
    command: DrawGuessCommand,
    opts: { readonly userId?: string; readonly system?: boolean; readonly nowMs?: number } = {},
  ): DrawGuessState => {
    const shared = {
      controlledSeat: null,
      nowMs: opts.nowMs ?? 1000,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const context: CommandContext =
      opts.system === true
        ? { ...shared, actor: { kind: 'system', effectId: 'effect:1' } }
        : { ...shared, actor: { kind: 'user', userId: opts.userId ?? 'host' } };
    const decision = drawGuessEngine.decide(current, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    return decision.events.reduce(drawGuessEngine.evolve, current);
  };
  let state = lobbyState(true);
  state = dispatch(state, { type: 'drawguess.game.begin' });
  state = dispatch(
    state,
    {
      type: 'drawguess.words.dealt',
      gameSequence: state.gameSequence,
      turnIndex: 0,
      choices: [
        { word: '苹果', pinyinInitials: 'p g' },
        { word: '香蕉', pinyinInitials: 'x j' },
        { word: '西瓜', pinyinInitials: 'x g' },
      ],
    },
    { system: true },
  );
  if (state.phase.kind !== 'wordSelect') throw new Error('expected wordSelect phase');
  state = dispatch(state, {
    type: 'drawguess.word.choose',
    word: '苹果',
    phaseRevision: state.phaseRevision,
    turnIndex: state.turnIndex,
  });
  const drawing = state.phase;
  if (drawing.kind !== 'drawing') throw new Error('expected drawing phase');
  if (target === 'drawing') return state;
  state = dispatch(
    state,
    { type: 'drawguess.phase.settleExpired' },
    { system: true, nowMs: drawing.deadlineAt },
  );
  if (state.phase.kind !== 'roundEnd') throw new Error('expected roundEnd phase');
  return state;
}

describe('createDrawGuessRoomShellModel', () => {
  it('assembles the lobby shell from the hook projections', () => {
    const state = lobbyState(true);
    const caps = capabilities();
    const hostManagement = { task: null, actions: [] };
    const onSeatPress = vi.fn();
    const openReview = vi.fn();
    const model = createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: '1234',
      viewer: { userId: 'host', isHost: true, seat: 0 },
      capabilities: caps,
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: { normalPacks: 4, goldenPacks: 1 },
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state: projectDrawGuessStateForUser(state, state.hostUserId),
      revision: 5,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: true,
      buildHostManagement: () => hostManagement,
      releaseBot: vi.fn(),
      review: null,
    });
    expect(model.roomCode).toBe('1234');
    expect(model.capabilities).toBe(caps);
    expect(model.header.userAction?.packCount).toBe(5);
    expect(model.seats.source.count).toBe(4);
    expect(model.seats.onSeatPress).toBe(onSeatPress);
    expect(model.seatConfirmation).toBeNull();
    expect(model.profile).toBeNull();
    expect(model.share).toBe(share);
    expect(model.playerActions).toEqual({
      message: null,
      progress: null,
      actions: [],
      group: null,
    });
    expect(model.hostManagement).toBe(hostManagement);
    expect(model.controlledSeat).toBeNull();
    // The shell phase anchor carries the state phase kind verbatim.
    expect(model.phase).toBe('lobby');

    const endedModel = createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: '1234',
      viewer: { userId: 'u1', isHost: false, seat: 1 },
      capabilities: caps,
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'u1', avatarUrl: null },
      gachaStatus: { normalPacks: 4, goldenPacks: 1 },
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state: { ...state, phase: { kind: 'ended', totalScores: {} } },
      revision: 5,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress,
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: false,
      buildHostManagement: () => hostManagement,
      releaseBot: vi.fn(),
      review: { isEnabled: true, onPress: openReview },
    });
    expect(endedModel.phase).toBe('ended');
    const endedBottom = endedModel.playerActions;
    expect(endedBottom.message).toBeNull();
    expect(endedBottom.actions).toHaveLength(1);
    const [reviewButton] = endedBottom.actions;
    expect(reviewButton).toMatchObject({
      key: 'review',
      label: '本局复盘',
      audience: 'anyone',
      category: 'resource',
      testID: 'room-review-open',
      press: { kind: 'open' },
    });
    assertRoomKeyKind(reviewButton, 'ready');
    expect(readyRoomKeyPress(reviewButton)).toBe(openReview);
  });

  it('shows 等待房主开始游戏 to a seated non-host and no hint without bots', () => {
    const state = lobbyState(false);
    const model = createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: '1234',
      viewer: { userId: 'u1', isHost: false, seat: 0 },
      capabilities: capabilities(),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'u1', avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state: projectDrawGuessStateForUser(state, 'u1'),
      revision: 1,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: true,
      buildHostManagement: () => null,
      releaseBot: vi.fn(),
      review: null,
    });
    expect(model.playerActions).toEqual({
      message: '等待房主开始游戏',
      progress: null,
      actions: [],
      group: null,
    });
    expect(model.controlledSeat).toBeNull();
  });
});

describe('createDrawGuessRoomShellModel — roundEnd stage', () => {
  it('badges the drawer primary and a guesser who got it success', () => {
    const state = playFirstTurn('drawing');
    const model = createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: '1234',
      viewer: { userId: 'host', isHost: true, seat: 0 },
      capabilities: capabilities(),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: { normalPacks: 4, goldenPacks: 1 },
      onUserActionPress: vi.fn(),
      connection: { status: { kind: 'live' }, pendingDurableCount: 0, onRetryNow: vi.fn() },
      state: projectDrawGuessStateForUser(state, state.hostUserId),
      revision: 9,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: false,
      buildHostManagement: () => ({ task: null, actions: [] }),
      releaseBot: vi.fn(),
      review: null,
    });
    expect(model.seats.source.getSeat(0).statusBadge).toEqual({ label: '画手中', tone: 'primary' });
    expect(model.seats.source.getSeat(1).statusBadge).toBeNull();
  });

  it('leaves the bottom panel empty during roundEnd: the information bar carries the wait', () => {
    const state = playFirstTurn('roundEnd');
    const model = createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: '1234',
      viewer: { userId: 'host', isHost: true, seat: 0 },
      capabilities: capabilities(),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: 'host', avatarUrl: null },
      gachaStatus: { normalPacks: 4, goldenPacks: 1 },
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state: projectDrawGuessStateForUser(state, state.hostUserId),
      revision: 9,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: false,
      buildHostManagement: () => ({ task: null, actions: [] }),
      releaseBot: vi.fn(),
      review: null,
    });
    expect(model.playerActions).toEqual({
      message: null,
      progress: null,
      actions: [],
      group: null,
    });
  });
});

describe('createDrawGuessRoomShellModel — ended review entry', () => {
  const ended = playDrawGuessTestGame([]);

  function endedShell(viewer: RoomViewer, review: RoomReviewEntry | null) {
    return createDrawGuessRoomShellModel({
      commands: testKeyGroup(),
      roomCode: ended.roomCode,
      viewer,
      capabilities: capabilities(),
      onBack: vi.fn<() => void>(),
      onTitlePress: vi.fn(),
      user: { id: viewer.userId, avatarUrl: null },
      gachaStatus: null,
      onUserActionPress: vi.fn(),
      connection: {
        status: { kind: 'live' },
        pendingDurableCount: 0,
        onRetryNow: vi.fn(),
      },
      state: projectDrawGuessStateForUser(ended, viewer.userId),
      revision: 40,
      controlledSeat: null,
      seatsVisuallyDisabled: false,
      onSeatPress: vi.fn(),
      onBotSeatLongPress: null,
      seatController,
      profileSelection: null,
      onProfileClose: vi.fn(),
      onProfileLeaveSeat: vi.fn(),
      share,
      isLobby: false,
      buildHostManagement: () => null,
      releaseBot: vi.fn(),
      review,
    });
  }

  it('offers the review to a spectator as well', () => {
    const model = endedShell(viewerFor('spectator'), { isEnabled: true, onPress: vi.fn() });
    expect(model.playerActions).toMatchObject({
      message: null,
      actions: [{ key: 'review', audience: 'anyone' }],
    });
  });

  it('gives the host the same review lookup as everyone, never a host move', () => {
    const model = endedShell(viewerFor('host'), { isEnabled: true, onPress: vi.fn() });
    expect(model.playerActions.actions.map((action) => [action.key, action.slot?.kind])).toEqual([
      ['review', 'review'],
    ]);
  });

  it('fails fast when an ended room has no review entry', () => {
    expect(() => endedShell(viewerFor('seated'), null)).toThrow(
      'Review entry missing in a phase that shows the review',
    );
  });
});
