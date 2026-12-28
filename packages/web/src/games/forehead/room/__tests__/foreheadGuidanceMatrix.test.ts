/**
 * Forehead guidance matrix: every (phase × viewer) cell declared in
 * foreheadGuidanceMatrix.ts is held true against createForeheadRoomShellModel,
 * with states played through the real engine.
 */
import {
  type ForeheadPhaseKind,
  type ForeheadState,
  type ForeheadView,
  getForeheadOccupiedSeatCount,
} from '@game-judge/game-engine/games/forehead/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import {
  answerForeheadTestAsk,
  buildForeheadTestLobby,
  driveForeheadTestCommand,
  endForeheadTestGame,
  playForeheadTestMove,
  startForeheadTestGame,
  viewForeheadAs,
  voidForeheadTestGame,
} from '@/test-utils/foreheadState';
import { assertRoomKeyKind, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { FOREHEAD_GUIDANCE_MATRIX } from '../foreheadGuidanceMatrix';
import { createForeheadHostManagement, createForeheadRoomShellModel } from '../foreheadRoomAdapter';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showDismissAlert: vi.fn() }));

const PHASES = ['lobby', 'playing', 'ended'] as const satisfies readonly ForeheadPhaseKind[];

const openLobby = () =>
  driveForeheadTestCommand(buildForeheadTestLobby(), { type: 'room.seat.kick', seat: 3 });
const askingGame = (firstSeat?: number) =>
  startForeheadTestGame(buildForeheadTestLobby(), firstSeat);
const guessingGame = (firstSeat?: number) => answerForeheadTestAsk(askingGame(firstSeat), true);
const endedGame = () => endForeheadTestGame(askingGame());

/** Every way a phase can stand: a running game waits for one of a turn's two answers. */
const STATES = [
  ['lobby', 'with every seat taken', () => buildForeheadTestLobby()],
  ['lobby', 'with a seat open', openLobby],
  [
    'lobby',
    'after a game nobody solved',
    () => voidForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby({ humans: 0 }))),
  ],
  ['playing', 'at the question of a turn', () => askingGame()],
  ['playing', 'at the guess of a turn', () => guessingGame()],
  ['ended', 'with its ranking', endedGame],
] as const satisfies readonly (readonly [ForeheadPhaseKind, string, () => ForeheadState])[];

/** Host controls are built on the host's device only. */
const asHost = (state: ForeheadState) => viewForeheadAs(state, 'host');

function capabilities(isSetup = true, isRoomFull = true): RoomCapabilities {
  return {
    ...createRoomSetupCapabilities({
      isSetup,
      isHost: true,
      mySeat: 0,
      supportsBots: true,
      hasOccupiedSeats: true,
      isRoomFull,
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

describe('Forehead host controls', () => {
  const submit = vi.fn(async () => true);
  beforeEach(() => submit.mockClear());

  function hostModel(state: ForeheadView, roomCapabilities?: RoomCapabilities) {
    const isRoomFull = getForeheadOccupiedSeatCount(state) === state.config.numberOfPlayers;
    return createForeheadHostManagement({
      state,
      submit,
      capabilities: roomCapabilities ?? capabilities(state.phase.kind === 'lobby', isRoomFull),
    });
  }
  const hostAction = (state: ForeheadView, key: string) =>
    hostModel(state).actions.find((action) => action.key === key);

  it.each([
    [
      'a full lobby',
      buildForeheadTestLobby,
      [HOST_ACTION_KEYS.startGame, HOST_ACTION_KEYS.configureGame, HOST_ACTION_KEYS.clearSeats],
    ],
    [
      'a lobby with a seat open',
      openLobby,
      [
        HOST_ACTION_KEYS.startGame,
        HOST_ACTION_KEYS.configureGame,
        HOST_ACTION_KEYS.fillBots,
        HOST_ACTION_KEYS.clearSeats,
      ],
    ],
    [
      'a game at the question of a turn',
      askingGame,
      [HOST_ACTION_KEYS.skipTurn, HOST_ACTION_KEYS.restart],
    ],
    [
      'a game at the guess of a turn',
      guessingGame,
      [HOST_ACTION_KEYS.skipTurn, HOST_ACTION_KEYS.restart],
    ],
    // The ended host keeps restart only: the review is everyone's lookup (design A23).
    ['an ended game', endedGame, [HOST_ACTION_KEYS.restart]],
  ] as const)('exposes only the expected host actions in %s', (_state, build, expected) => {
    const keys = hostModel(asHost(build())).actions.map((action) => action.key);
    expect(keys.toSorted()).toEqual(expected.toSorted());
  });

  it('marks the lobby host task as pending even when seats are missing', () => {
    expect(hostModel(asHost(openLobby())).pendingActionKeys).toEqual([HOST_ACTION_KEYS.startGame]);
  });

  it('runs each setup action through its capability', () => {
    const roomCapabilities = capabilities(true, false);
    const actions = hostModel(asHost(openLobby()), roomCapabilities).actions;
    for (const [actionKey, capability, expectedArgs] of [
      [HOST_ACTION_KEYS.configureGame, roomCapabilities.canConfigureGame, []],
      [HOST_ACTION_KEYS.fillBots, roomCapabilities.canFillBots, [HOST_ACTION_KEYS.fillBots]],
      [HOST_ACTION_KEYS.clearSeats, roomCapabilities.canClearSeats, [HOST_ACTION_KEYS.clearSeats]],
    ] as const) {
      const action = actions.find((entry) => entry.key === actionKey);
      if (roomKeyState(action)?.kind !== 'ready' || !capability.isAllowed)
        throw new Error(`Missing enabled setup action: ${actionKey}`);
      pressRoomKey(action);
      // A command key hands its own key to the capability as the actionKey it submits with.
      expect(capability.execute).toHaveBeenCalledOnce();
      expect(capability.execute).toHaveBeenCalledWith(...expectedArgs);
    }
  });

  // The packs are ticked in the lobby card, so the room already holds them: the question repeats
  // what will be dealt, and the command confirms exactly those packs.
  it('asks before the deal with every ticked pack in the question, then starts the game', () => {
    const state = asHost(buildForeheadTestLobby({ themes: ['animals', 'jobs'] }));
    const action = hostAction(state, HOST_ACTION_KEYS.startGame);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toEqual({
      title: '开始游戏？',
      body: '词库：动物、职业，共 72 张',
      subject: '0:animals,jobs',
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      '开始游戏',
      {
        type: 'forehead.game.begin',
        gameSequence: state.gameSequence,
        expectedPhase: 'lobby',
        expectedThemes: ['animals', 'jobs'],
      },
      { actionKey: HOST_ACTION_KEYS.startGame },
    );
  });

  it('says how many players are missing before the game can start', () => {
    expect(roomKeyState(hostAction(asHost(openLobby()), HOST_ACTION_KEYS.startGame))).toEqual({
      kind: 'blocked',
      reason: '座位尚未坐满（还差 1 人）',
    });
  });

  it.each([
    ['question', askingGame],
    ['guess', guessingGame],
  ] as const)('skips the named seat at the %s of its turn', (_step, build) => {
    const state = asHost(build(1));
    if (state.phase.kind !== 'playing') throw new Error('expected a running game');
    const { turnSequence } = state.phase.board;
    const action = hostAction(state, HOST_ACTION_KEYS.skipTurn);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toMatchObject({
      title: '跳过 2 号本回合？',
      body: '保留本回合已记的罚签，下圈仍可行动。',
      confirmLabel: '跳过',
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      '跳过本回合',
      { type: 'forehead.turn.skip', gameSequence: state.gameSequence, turnSequence, seat: 1 },
      { actionKey: HOST_ACTION_KEYS.skipTurn },
    );
  });

  // The seat answers its question while the host reads the dialog: the turn is still the same one.
  it('keeps the skip question open for the whole turn and asks a new one for the next', () => {
    const asking = askingGame();
    const guessing = answerForeheadTestAsk(asking, false);
    const nextTurn = playForeheadTestMove(guessing, 'pass');
    const [first, sameTurn, next] = [asking, guessing, nextTurn].map(
      (state) => hostAction(asHost(state), HOST_ACTION_KEYS.skipTurn)?.confirmation?.subject,
    );
    expect(first).toEqual(expect.any(String));
    expect(sameTurn).toBe(first);
    expect(next).not.toBe(first);
  });

  it('declares a dangerous confirmation for terminal restart', () => {
    const state = asHost(endedGame());
    const action = hostAction(state, HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toMatchObject({
      title: '重新开始？',
      tone: 'danger',
      confirmLabel: '重新开始',
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      '重新开始',
      {
        type: 'forehead.game.restart',
        gameSequence: state.gameSequence,
        expectedPhase: 'ended',
      },
      { actionKey: HOST_ACTION_KEYS.restart },
    );
  });

  it('closes on a secondary restart; the review is a lookup, never a host move', () => {
    const model = hostModel(asHost(endedGame()));
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }],
    });
    expect(model.actions.map((action) => action.key)).not.toContain(HOST_ACTION_KEYS.review);
    expect(model.pendingActionKeys).toEqual([]);
  });

  it('holds every other command key while the start is in flight', () => {
    const flight = { inFlight: true, pendingKey: HOST_ACTION_KEYS.startGame };
    const state = asHost(buildForeheadTestLobby());
    expect(roomKeyState(hostAction(state, HOST_ACTION_KEYS.startGame), flight)).toEqual({
      kind: 'busy',
    });
    expect(roomKeyState(hostAction(state, HOST_ACTION_KEYS.clearSeats), flight)).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  // The restart declares its confirmation; the menu asks it and only then presses it.
  it('submits in-game restart only after confirmation', () => {
    const state = asHost(askingGame());
    const action = hostAction(state, HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation?.facts).toContainEqual(['结算', '不结算战绩与奖励。']);
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledExactlyOnceWith(
      '重新开始',
      {
        type: 'forehead.game.restart',
        gameSequence: state.gameSequence,
        expectedPhase: 'playing',
      },
      { actionKey: HOST_ACTION_KEYS.restart },
    );
  });
});

const seatController: RoomSeatController = {
  pendingAction: null,
  isSubmitting: false,
  requestTakeSeat: vi.fn(),
  requestMoveSeat: vi.fn(),
  confirm: vi.fn(async () => undefined),
  cancel: vi.fn(),
};

/** What the shell shows `audience`, built from the view that viewer's own device receives. */
function shellModel(
  authority: ForeheadState,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
) {
  const viewer = viewerFor(audience);
  const state = viewForeheadAs(authority, viewer.userId);
  const model = createForeheadRoomShellModel({
    roomCode: '1234',
    commands: testKeyGroup(),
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
    state,
    revision: 5,
    controlledSeat: null,
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    seatController,
    profileSelection: null,
    gameDetails: null,
    onProfileClose: vi.fn(),
    onProfileLeaveSeat: vi.fn(),
    share: {
      isVisible: false,
      roomCode: '1234',
      roomUrl: 'https://example.test/1234',
      open: vi.fn(),
      close: vi.fn(),
      copyLink: vi.fn(async () => undefined),
      shareImage: vi.fn(async () => undefined),
    },
    isLobby: state.phase.kind === 'lobby',
    buildHostManagement,
    releaseBot: vi.fn(),
    review: state.phase.kind === 'ended' ? { isEnabled: true, onPress: vi.fn() } : null,
  });
  expectZoneHierarchy(model, `${model.phase} x ${audience}`);
  return model;
}

describe('FOREHEAD_GUIDANCE_MATRIX', () => {
  it('builds host controls only for the host viewer', () => {
    const buildHostManagement = vi.fn(() => ({ task: null, actions: [] }));
    const lobby = buildForeheadTestLobby();
    shellModel(lobby, 'seated', buildHostManagement);
    shellModel(lobby, 'spectator', buildHostManagement);
    expect(buildHostManagement).not.toHaveBeenCalled();

    shellModel(lobby, 'host', buildHostManagement);
    expect(buildHostManagement).toHaveBeenCalledOnce();
  });

  it('covers exactly the engine phase list, each exempt cell with a reason', () => {
    expect(Object.keys(FOREHEAD_GUIDANCE_MATRIX).toSorted()).toEqual(PHASES.toSorted());
    expect(new Set(STATES.map(([phase]) => phase))).toEqual(new Set(PHASES));
    for (const row of Object.values(FOREHEAD_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(STATES)('holds every viewer cell in %s %s', (phase, _standing, build) => {
    const state = build();
    expect(state.phase.kind).toBe(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = FOREHEAD_GUIDANCE_MATRIX[phase][viewer];
      const { message } = shellModel(state, viewer).playerActions;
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
