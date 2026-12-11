/**
 * Drawbluff guidance matrix: every (phase × viewer) cell declared in
 * drawbluffGuidanceMatrix.ts is held true against createDrawbluffRoomShellModel,
 * with states produced by the real engine (the game ends through the
 * engine's terminal seam).
 */
import {
  DEFAULT_DRAWBLUFF_CONFIG,
  DRAWBLUFF_PHASES,
  type DrawbluffCommand,
  drawbluffEngine,
  type DrawbluffPhaseKind,
  type DrawbluffState,
  getDrawbluffOccupiedSeatCount,
  projectDrawbluffStateForUser,
} from '@game-judge/game-engine/games/drawbluff/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import { endDrawbluffTestGame } from '@/test-utils/drawbluffState';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { assertRoomKeyKind, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { DRAWBLUFF_GUIDANCE_MATRIX } from '../drawbluffGuidanceMatrix';
import {
  createDrawbluffHostManagement,
  createDrawbluffRoomShellModel,
} from '../drawbluffRoomAdapter';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showDismissAlert: vi.fn() }));

type CommandContext = Parameters<typeof drawbluffEngine.decide>[2];

function drive(
  state: DrawbluffState,
  command: DrawbluffCommand,
  options: {
    userId?: string;
    nowMs?: number;
    system?: boolean;
    controlledSeat?: number | null;
  } = {},
): DrawbluffState {
  const context: CommandContext =
    options.system === true
      ? {
          actor: { kind: 'system', effectId: 'settle-effect' },
          controlledSeat: null,
          nowMs: options.nowMs ?? 1000,
          commandId: command.type,
          randomSeed: 'seed',
        }
      : {
          actor: { kind: 'user', userId: options.userId ?? 'host' },
          controlledSeat: options.controlledSeat ?? null,
          nowMs: options.nowMs ?? 1000,
          commandId: command.type,
          randomSeed: 'seed',
        };
  const decision = drawbluffEngine.decide(state, command, context);
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(drawbluffEngine.evolve, state);
}

function lobbyState(fillRemainingSeats = true): DrawbluffState {
  let state = drawbluffEngine.createInitialState(
    { ...DEFAULT_DRAWBLUFF_CONFIG, numberOfPlayers: 4 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  state = drive(state, { type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
  state = drive(
    state,
    { type: 'room.seat.take', seat: 1, profile: { displayName: 'P1' } },
    {
      userId: 'u1',
    },
  );
  if (fillRemainingSeats) state = drive(state, { type: 'room.seat.fillBots' });
  return state;
}

function startedState(): DrawbluffState {
  const state = drive(lobbyState(), { type: 'drawbluff.game.begin' });
  return state;
}

function playingState(): DrawbluffState {
  const state = startedState();
  if (state.phase.kind !== 'playing') throw new Error('expected playing');
  return state;
}

function stateFor(phase: DrawbluffPhaseKind): DrawbluffState {
  switch (phase) {
    case 'lobby':
      return lobbyState();
    case 'playing':
      return playingState();
    case 'ended': {
      const state = endDrawbluffTestGame(playingState());
      if (state.phase.kind !== 'ended') throw new Error('expected ended');
      return state;
    }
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

describe('Drawbluff host controls', () => {
  const submit = vi.fn(async () => true);
  function hostModel(
    state: DrawbluffState,
    roomCapabilities = capabilities(
      state.phase.kind === 'lobby',
      getDrawbluffOccupiedSeatCount(state) === state.config.numberOfPlayers,
    ),
  ) {
    return createDrawbluffHostManagement({
      state: projectDrawbluffStateForUser(state, 'host'),
      submit,
      capabilities: roomCapabilities,
    });
  }
  it.each(DRAWBLUFF_PHASES)('exposes only the expected host actions in %s', (phase) => {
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
    if (phase === 'playing') expectedKeys.push(HOST_ACTION_KEYS.restart);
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

  // The action declares its confirmation; the action zone or the menu asks it, then presses it.
  it('declares the game start confirmation and dispatches once confirmed', () => {
    submit.mockClear();
    const action = hostModel(lobbyState()).actions.find(
      (entry) => entry.key === HOST_ACTION_KEYS.startGame,
    );
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toMatchObject({ body: '将开始本局对局' });
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '开始游戏',
      { type: 'drawbluff.game.begin' },
      { actionKey: HOST_ACTION_KEYS.startGame },
    );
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
        type: 'drawbluff.game.restart',
        gameSequence: state.gameSequence,
        wasEnded: true,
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

  it('draws the lobby transition busy while its own command is in flight', () => {
    const key = HOST_ACTION_KEYS.startGame;
    const flight = { inFlight: true, pendingKey: key };
    const actions = hostModel(lobbyState()).actions;
    expect(
      roomKeyState(
        actions.find((entry) => entry.key === key),
        flight,
      )?.kind,
    ).toBe('busy');
    // Every other command key is held while this one is in flight.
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
    expect(action.confirmation?.body).toContain('不结算完成奖励');
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '重新开始',
      {
        type: 'drawbluff.game.restart',
        gameSequence: state.gameSequence,
        wasEnded: false,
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
  state: DrawbluffState,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
  options: {
    controlledSeat?: number | null;
  } = {},
) {
  const viewer = viewerFor(audience);
  const model = createDrawbluffRoomShellModel({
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
    state: projectDrawbluffStateForUser(state, viewer.userId),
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
  state: DrawbluffState,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
): string | null {
  return shellModel(state, audience, buildHostManagement).playerActions.message;
}

describe('DRAWBLUFF_GUIDANCE_MATRIX', () => {
  it('builds host controls only for the host viewer', () => {
    const buildHostManagement = vi.fn(() => ({ task: null, actions: [] }));
    bottomMessage(lobbyState(), 'seated', buildHostManagement);
    bottomMessage(lobbyState(), 'spectator', buildHostManagement);
    expect(buildHostManagement).not.toHaveBeenCalled();

    bottomMessage(lobbyState(), 'host', buildHostManagement);
    expect(buildHostManagement).toHaveBeenCalledOnce();
  });

  it('covers exactly the engine phase list, each exempt cell with a reason', () => {
    expect(Object.keys(DRAWBLUFF_GUIDANCE_MATRIX).sort()).toEqual([...DRAWBLUFF_PHASES].sort());
    for (const row of Object.values(DRAWBLUFF_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(DRAWBLUFF_PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = DRAWBLUFF_GUIDANCE_MATRIX[phase][viewer];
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
