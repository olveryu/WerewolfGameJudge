/**
 * Decrypto guidance matrix: every (phase × viewer) cell declared in
 * decryptoGuidanceMatrix.ts is held true against createDecryptoRoomShellModel,
 * with states produced by playing the real engine through each phase.
 */
import {
  DECRYPTO_PHASES,
  type DecryptoPhaseKind,
  type DecryptoView,
  getDecryptoOccupiedSeatCount,
} from '@game-judge/game-engine/games/decrypto/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import { COMMAND_IN_FLIGHT_REASON } from '@/features/room/model/RoomAction';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import {
  buildDecryptoStateForPhase,
  buildDecryptoTestLobby,
  buildDecryptoTiebreakSubmitTestGame,
  decryptoTestSeat,
  submitDecryptoTestAsSeat,
  submitDecryptoTestClues,
  toDecryptoTestView,
} from '@/test-utils/decryptoState';
import { expectZoneHierarchy } from '@/test-utils/expectZoneHierarchy';
import { assertRoomKeyKind, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';

import { DECRYPTO_GUIDANCE_MATRIX } from '../decryptoGuidanceMatrix';
import { createDecryptoHostManagement, createDecryptoRoomShellModel } from '../decryptoRoomAdapter';

vi.mock('@/utils/alertPresets', () => ({ showErrorToast: vi.fn(), showDismissAlert: vi.fn() }));

function stateFor(phase: DecryptoPhaseKind): DecryptoView {
  return toDecryptoTestView(buildDecryptoStateForPhase(phase));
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

describe('Decrypto host controls', () => {
  const submit = vi.fn(async () => true);
  function hostModel(
    state: DecryptoView,
    roomCapabilities = capabilities(
      state.phase.kind === 'lobby',
      getDecryptoOccupiedSeatCount(state) === state.config.numberOfPlayers,
    ),
  ) {
    return createDecryptoHostManagement({
      state,
      submit,
      capabilities: roomCapabilities,
    });
  }
  it.each(DECRYPTO_PHASES)('exposes only the expected host actions in %s', (phase) => {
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
    // Preparing aborts through the same menu entry as a running match.
    if (phase === 'preparing' || phase === 'playing') expectedKeys.push(HOST_ACTION_KEYS.restart);
    if (phase === 'ended') {
      expectedKeys.push(HOST_ACTION_KEYS.restart);
    }
    expect(actualKeys).toEqual(expectedKeys.sort());
  });

  it('offers the in-match restart in the menu while the cards are prepared', () => {
    const restart = hostModel(stateFor('preparing')).actions.find(
      (action) => action.key === HOST_ACTION_KEYS.restart,
    );
    expect(restart).toMatchObject({
      label: '重新开始',
      category: 'danger',
      stageMenuRole: 'abort',
    });
    expect(restart?.confirmation).toMatchObject({
      title: '重新开始？',
      body: '本局中止，回到准备。',
      facts: [
        ['清除', '本局进度'],
        ['保留', '座位和配置'],
        ['结算', '不结算完成奖励。'],
      ],
      confirmLabel: '重新开始',
    });
  });

  it('marks the lobby host task as pending even when seats are missing', () => {
    expect(hostModel(stateFor('lobby')).pendingActionKeys).toEqual([HOST_ACTION_KEYS.startGame]);
  });

  it('offers fill-bots only for an open lobby and runs each setup action through its capability', () => {
    const roomCapabilities = capabilities(true, false);
    const actions = hostModel(stateFor('lobby'), roomCapabilities).actions;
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

  it('dispatches game start only after host confirmation', async () => {
    submit.mockClear();
    const action = hostModel(stateFor('lobby')).actions.find(
      (entry) => entry.key === HOST_ACTION_KEYS.startGame,
    );
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toBeDefined();
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '开始游戏',
      { type: 'decrypto.game.begin' },
      { actionKey: HOST_ACTION_KEYS.startGame },
    );
  });

  it('fails fast when the ended game has no review entry', () => {
    expect(() => shellModel(stateFor('ended'), 'seated', undefined, { review: null })).toThrow(
      'Review entry missing in a phase that shows the review',
    );
  });

  it('confirms terminal restart before dispatch', async () => {
    submit.mockClear();
    const state = stateFor('ended');
    const action = hostModel(state).actions.find((entry) => entry.key === HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toBeDefined();
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '重新开始',
      {
        type: 'decrypto.game.restart',
        gameSequence: state.gameSequence,
        wasEnded: true,
      },
      { actionKey: HOST_ACTION_KEYS.restart },
    );
  });

  it('draws the lobby transition busy while its own command is in flight', () => {
    const key = HOST_ACTION_KEYS.startGame;
    // An open lobby, so fill-bots is offered too.
    const flight = { inFlight: true, pendingKey: key };
    const actions = hostModel(stateFor('lobby'), capabilities(true, false)).actions;
    expect(
      roomKeyState(
        actions.find((entry) => entry.key === key),
        flight,
      )?.kind,
    ).toBe('busy');
    for (const other of [HOST_ACTION_KEYS.fillBots, HOST_ACTION_KEYS.clearSeats]) {
      expect(
        roomKeyState(
          actions.find((entry) => entry.key === other),
          flight,
        ),
      ).toEqual({
        kind: 'blocked',
        reason: COMMAND_IN_FLIGHT_REASON,
      });
    }
  });

  it('holds the lobby transition while another room command is in flight', () => {
    const key = HOST_ACTION_KEYS.startGame;
    const action = hostModel(stateFor('lobby')).actions.find((entry) => entry.key === key);
    expect(roomKeyState(action, { inFlight: true, pendingKey: HOST_ACTION_KEYS.fillBots })).toEqual(
      { kind: 'blocked', reason: COMMAND_IN_FLIGHT_REASON },
    );
  });

  it('submits in-game restart only after confirmation', async () => {
    submit.mockClear();
    const state = stateFor('playing');
    const action = hostModel(state).actions.find((entry) => entry.key === HOST_ACTION_KEYS.restart);
    assertRoomKeyKind(action, 'ready');
    expect(action.confirmation).toBeDefined();
    pressRoomKey(action);
    expect(submit).toHaveBeenCalledWith(
      '重新开始',
      {
        type: 'decrypto.game.restart',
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
  state: DecryptoView,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
  options: {
    controlledSeat?: number | null;
    review?: RoomReviewEntry | null;
  } = {},
) {
  const viewer = viewerFor(audience);
  return createDecryptoRoomShellModel({
    commands: testKeyGroup(),
    roomCode: '1234',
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
    review:
      options.review === undefined
        ? state.phase.kind === 'ended'
          ? { isEnabled: true, onPress: vi.fn() }
          : null
        : options.review,
  });
}

function bottomMessage(
  state: DecryptoView,
  audience: RoomViewerAudience,
  buildHostManagement = () => ({ task: null, actions: [] }),
): string | null {
  const model = shellModel(state, audience, buildHostManagement);
  expectZoneHierarchy(model, `${model.phase} x ${audience}`);
  return model.playerActions.message;
}

describe('Decrypto submission badges', () => {
  function seatBadge(state: DecryptoView, seat: number) {
    return shellModel(state, 'host').seats.source.getSeat(seat).statusBadge;
  }

  it('badges a handed-in guess success and a guess still to write muted', () => {
    const guessing = submitDecryptoTestClues(buildDecryptoStateForPhase('playing'));
    if (guessing.phase.kind !== 'playing') throw new Error('Expected a playing game');
    const blueDecoder = decryptoTestSeat(guessing, 'blue', 'decoder');
    const purpleDecoder = decryptoTestSeat(guessing, 'purple', 'decoder');
    const state = submitDecryptoTestAsSeat(guessing, blueDecoder, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: guessing.gameSequence,
      round: guessing.phase.game.round,
      guess: guessing.phase.game.codes.blue,
    });
    const view = toDecryptoTestView(state);
    expect(seatBadge(view, blueDecoder)).toEqual({ label: '已提交答案', tone: 'success' });
    expect(seatBadge(view, purpleDecoder)).toEqual({ label: '待提交答案', tone: 'muted' });
  });

  it('badges a tiebreak answer still to write muted', () => {
    const view = toDecryptoTestView(buildDecryptoTiebreakSubmitTestGame(buildDecryptoTestLobby()));
    expect(seatBadge(view, 0)).toEqual({ label: '待提交加赛答案', tone: 'muted' });
  });
});

describe('DECRYPTO_GUIDANCE_MATRIX', () => {
  it('builds host controls only for the host viewer', () => {
    const buildHostManagement = vi.fn(() => ({ task: null, actions: [] }));
    bottomMessage(stateFor('lobby'), 'seated', buildHostManagement);
    bottomMessage(stateFor('lobby'), 'spectator', buildHostManagement);
    expect(buildHostManagement).not.toHaveBeenCalled();

    bottomMessage(stateFor('lobby'), 'host', buildHostManagement);
    expect(buildHostManagement).toHaveBeenCalledOnce();
  });

  it('covers exactly the engine phase list, each exempt cell with a reason', () => {
    expect(Object.keys(DECRYPTO_GUIDANCE_MATRIX).sort()).toEqual([...DECRYPTO_PHASES].sort());
    for (const row of Object.values(DECRYPTO_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(DECRYPTO_PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = stateFor(phase);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = DECRYPTO_GUIDANCE_MATRIX[phase][viewer];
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
