/**
 * Forehead guidance matrix: every (phase × viewer) cell declared in
 * foreheadGuidanceMatrix.ts is held true against createForeheadRoomShellModel,
 * with states played through the real engine.
 */
import {
  type ForeheadPhaseKind,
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
  buildForeheadTestLobby,
  driveForeheadTestCommand,
  endForeheadTestGame,
  startForeheadTestGame,
  viewForeheadAs,
} from '@/test-utils/foreheadState';
import { assertRoomKeyKind, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { FOREHEAD_GUIDANCE_MATRIX } from '../foreheadGuidanceMatrix';
import { createForeheadHostManagement, createForeheadRoomShellModel } from '../foreheadRoomAdapter';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showDismissAlert: vi.fn() }));

const PHASES = ['lobby', 'playing', 'ended'] as const satisfies readonly ForeheadPhaseKind[];

/** Every projection here is the host's: the shell model reads only what all viewers share. */
const asHost = (state: Parameters<typeof viewForeheadAs>[0]) => viewForeheadAs(state, 'host');

function lobbyState(fillRemainingSeats = true): ForeheadView {
  const full = buildForeheadTestLobby();
  return asHost(
    fillRemainingSeats ? full : driveForeheadTestCommand(full, { type: 'room.seat.kick', seat: 3 }),
  );
}

const playingState = () => asHost(startForeheadTestGame(buildForeheadTestLobby()));

function stateFor(phase: ForeheadPhaseKind): ForeheadView {
  switch (phase) {
    case 'lobby':
      return lobbyState();
    case 'playing':
      return playingState();
    case 'ended':
      return asHost(endForeheadTestGame(startForeheadTestGame(buildForeheadTestLobby())));
  }
}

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
  const openThemePicker = vi.fn();
  function hostModel(
    state: ForeheadView,
    roomCapabilities = capabilities(
      state.phase.kind === 'lobby',
      getForeheadOccupiedSeatCount(state) === state.config.numberOfPlayers,
    ),
  ) {
    return createForeheadHostManagement({
      state,
      submit,
      openThemePicker,
      capabilities: roomCapabilities,
    });
  }
  it.each(PHASES)('exposes only the expected host actions in %s', (phase) => {
    const actions = hostModel(stateFor(phase)).actions;
    const actualKeys = actions.map((action) => action.key).sort();
    const expectedKeys: string[] = [];
    if (phase === 'lobby') {
      expectedKeys.push(
        HOST_ACTION_KEYS.startGame,
        HOST_ACTION_KEYS.configureGame,
        HOST_ACTION_KEYS.clearSeats,
      );
    }
    if (phase === 'playing') expectedKeys.push(HOST_ACTION_KEYS.skipTurn, HOST_ACTION_KEYS.restart);
    // The ended host keeps restart only: the review is everyone's lookup (design A23).
    if (phase === 'ended') expectedKeys.push(HOST_ACTION_KEYS.restart);
    expect(actualKeys).toEqual(expectedKeys.sort());
  });

  it('marks the lobby host task as pending even when seats are missing', () => {
    expect(hostModel(lobbyState(false)).pendingActionKeys).toEqual([HOST_ACTION_KEYS.startGame]);
  });

  it('offers fill-bots only for an open lobby and runs each setup action through its capability', () => {
    const roomCapabilities = capabilities(true, false);
    const actions = hostModel(lobbyState(false), roomCapabilities).actions;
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
    expect(actions.map((action) => action.key)).toContain(HOST_ACTION_KEYS.fillBots);
  });

  // The pick of the packs is the start's own question: no confirmation stands before it.
  it('opens the pack picker from the start key and submits nothing itself', () => {
    submit.mockClear();
    const action = hostModel(lobbyState()).actions.find(
      (entry) => entry.key === HOST_ACTION_KEYS.startGame,
    );
    assertRoomKeyKind(action, 'ready');
    expect(action).toMatchObject({ category: 'host', opensDialog: true });
    expect(action.confirmation).toBeUndefined();
    pressRoomKey(action);
    expect(openThemePicker).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    const short = hostModel(lobbyState(false)).actions.find(
      (entry) => entry.key === HOST_ACTION_KEYS.startGame,
    );
    expect(roomKeyState(short)).toEqual({
      kind: 'blocked',
      reason: expect.stringMatching(/^座位尚未坐满/) as unknown,
    });
  });

  it('declares a dangerous confirmation for terminal restart', () => {
    submit.mockClear();
    const state = stateFor('ended');
    const action = hostModel(state).actions.find((entry) => entry.key === HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toMatchObject({
      title: '重新开始？',
      tone: 'danger',
      confirmLabel: '重新开始',
    });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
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
    const model = hostModel(stateFor('ended'));
    expect(model.task).toEqual({
      kind: 'moves',
      moves: [{ actionKey: HOST_ACTION_KEYS.restart, standing: 'available' }],
    });
    expect(model.actions.map((action) => action.key)).not.toContain(HOST_ACTION_KEYS.review);
    expect(model.pendingActionKeys).toEqual([]);
  });

  it('holds every command key while the start is in flight', () => {
    const flight = { inFlight: true, pendingKey: HOST_ACTION_KEYS.startGame };
    const actions = hostModel(lobbyState()).actions;
    expect(
      roomKeyState(
        actions.find((entry) => entry.key === HOST_ACTION_KEYS.clearSeats),
        flight,
      ),
    ).toEqual({
      kind: 'blocked',
      reason: COMMAND_IN_FLIGHT_REASON,
    });
  });

  // The restart declares its confirmation; the menu asks it and only then presses it.
  it('submits in-game restart only after confirmation', () => {
    submit.mockClear();
    const state = playingState();
    const action = hostModel(state).actions.find((entry) => entry.key === HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation?.body).toContain('本局不会计入战绩和奖励');
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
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

function shellModel(
  state: ForeheadView,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
  options: {
    controlledSeat?: number | null;
  } = {},
) {
  const viewer = viewerFor(audience);
  const model = createForeheadRoomShellModel({
    roomCode: '1234',
    commands: testKeyGroup(),
    viewer,
    capabilities: capabilities(),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    onTitleLongPress: vi.fn(),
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
    controlledSeat: options.controlledSeat ?? null,
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: null,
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

function bottomMessage(
  state: ForeheadView,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
): string | null {
  return shellModel(state, audience, buildHostManagement).playerActions.message;
}

describe('FOREHEAD_GUIDANCE_MATRIX', () => {
  it('builds host controls only for the host viewer', () => {
    const buildHostManagement = vi.fn(() => ({ task: null, actions: [] }));
    bottomMessage(lobbyState(), 'seated', buildHostManagement);
    bottomMessage(lobbyState(), 'spectator', buildHostManagement);
    expect(buildHostManagement).not.toHaveBeenCalled();

    bottomMessage(lobbyState(), 'host', buildHostManagement);
    expect(buildHostManagement).toHaveBeenCalledOnce();
  });

  it('covers exactly the engine phase list, each exempt cell with a reason', () => {
    expect(Object.keys(FOREHEAD_GUIDANCE_MATRIX).sort()).toEqual([...PHASES].sort());
    for (const row of Object.values(FOREHEAD_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = FOREHEAD_GUIDANCE_MATRIX[phase][viewer];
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
