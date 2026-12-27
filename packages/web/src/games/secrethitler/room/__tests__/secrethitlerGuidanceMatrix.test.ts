/**
 * Secrethitler guidance matrix: every (phase × viewer) cell declared in
 * secrethitlerGuidanceMatrix.ts is held true against createSecrethitlerRoomShellModel,
 * with states produced by the real engine (the game ends through the
 * engine's terminal seam).
 */
import { secrethitlerActionId } from '@game-judge/game-engine/games/secrethitler/public';
import {
  getSecrethitlerNightParticipants,
  projectSecrethitlerStateForUser,
  SECRETHITLER_PHASES,
  type SecrethitlerState,
} from '@game-judge/game-engine/games/secrethitler/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomViewer, RoomViewerAudience } from '@/features/room/model/RoomViewer';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { expectZoneHierarchy, projectedLookupSlots } from '@/test-utils/expectZoneHierarchy';
import { roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { viewerFor } from '@/test-utils/roomViewer';
import {
  buildSecrethitlerPhaseStates,
  buildSecrethitlerTestLobby,
  secrethitlerNightViewCommand,
  secrethitlerTestScreen,
  sendSecrethitlerSeatCommand,
  startSecrethitlerTestGame,
} from '@/test-utils/secrethitlerState';
import { expectHostLineFollowsBeginKey } from '@/test-utils/viewingHostLine';

import { SECRETHITLER_GUIDANCE_MATRIX } from '../secrethitlerGuidanceMatrix';
import { secrethitlerInstruction } from '../secrethitlerPresentation';
import {
  createSecrethitlerHostManagement,
  createSecrethitlerRoomShellModel,
  hasSecrethitlerSettledRecord,
} from '../secrethitlerRoomAdapter';

function capabilities(): RoomCapabilities {
  return {
    ...createRoomSetupCapabilities({
      isSetup: true,
      isHost: true,
      mySeat: 0,
      supportsBots: true,
      hasOccupiedSeats: true,
      isRoomFull: true,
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

function roomShellModel(
  state: SecrethitlerState,
  audience: RoomViewerAudience,
  controlledSeat: number | null = null,
  review: RoomReviewEntry | null = state.phase.kind === 'ended'
    ? { isEnabled: true, onPress: vi.fn() }
    : null,
  viewer: RoomViewer = viewerFor(audience),
) {
  const projection = projectSecrethitlerStateForUser(state, viewer.userId);
  const model = createSecrethitlerRoomShellModel({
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
    state: projection,
    revision: 5,
    controlledSeat,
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
    buildHostManagement: () => ({ task: null, actions: [] }),
    releaseBot: vi.fn(),
    review,
    openIdentity: vi.fn(),
    openAction: vi.fn(),
    nightActions: [],
    nightMessage: null,
    isSelecting: false,
    // The record key shows once the first government settled (the shared record rule).
    history: {
      hasSettledRecord:
        state.phase.kind !== 'lobby' && hasSecrethitlerSettledRecord(projection.model),
      onPress: vi.fn(),
    },
  });
  expectZoneHierarchy(model, `${model.phase} x ${audience}`);
  return model;
}

describe('SECRETHITLER_GUIDANCE_MATRIX', () => {
  it.each([5, 6, 7, 10])(
    'colors only authorized unconfirmed first-night peer avatars for %i players',
    (count) => {
      const nights: SecrethitlerState[] = [];
      const election = startSecrethitlerTestGame(buildSecrethitlerTestLobby(count), (state) => {
        // The viewing step opens once the reveal narration has played.
        if (state.phase.kind === 'night' && !state.isAudioPlaying) nights.push(state);
      });
      const reveal = nights[0];
      if (reveal === undefined) throw new Error('Missing first-night reveal');
      const highlightedSeats = (
        state: SecrethitlerState,
        audience: RoomViewerAudience,
        controlledSeat: number | null = null,
      ) => {
        const source = roomShellModel(state, audience, controlledSeat).seats.source;
        return state.livingSeats.filter((seat) => source.getSeat(seat).highlight === 'danger');
      };
      for (const viewerSeat of reveal.livingSeats) {
        const audience = viewerSeat === 1 ? 'seated' : 'host';
        const controlledSeat = viewerSeat >= 2 ? viewerSeat : null;
        const source = roomShellModel(reveal, audience, controlledSeat).seats.source;
        const viewerRole = reveal.identities[viewerSeat];
        for (const seat of reveal.livingSeats) {
          const targetRole = reveal.identities[seat];
          const canSee =
            (viewerRole === 'fascist' || (viewerRole === 'hitler' && count <= 6)) &&
            seat !== viewerSeat &&
            (targetRole === 'fascist' || targetRole === 'hitler');
          expect(source.getSeat(seat).highlight).toBe(
            canSee ? 'danger' : controlledSeat === seat ? 'controlled' : 'none',
          );
          expect(
            source
              .getSeat(seat)
              .indicators?.markers.some((marker) => marker.key === 'night-reveal'),
          ).toBe(false);
        }
        if (getSecrethitlerNightParticipants(reveal).includes(viewerSeat)) {
          const acknowledged = sendSecrethitlerSeatCommand(
            reveal,
            viewerSeat,
            secrethitlerNightViewCommand(reveal, viewerSeat),
          );
          expect(highlightedSeats(acknowledged, audience, controlledSeat)).toEqual([]);
        }
      }
      expect(highlightedSeats(reveal, 'spectator')).toEqual([]);
      for (const state of [buildSecrethitlerTestLobby(count), election]) {
        expect(highlightedSeats(state, 'host')).toEqual([]);
        for (const seat of state.livingSeats.filter((candidate) => candidate >= 2))
          expect(highlightedSeats(state, 'host', seat)).toEqual([]);
      }
      const botParticipant = getSecrethitlerNightParticipants(reveal).find((seat) => seat >= 2);
      if (botParticipant !== undefined) {
        const ownHighlights = highlightedSeats(reveal, 'host');
        expect(highlightedSeats(reveal, 'host', botParticipant).length).toBeGreaterThan(0);
        expect(highlightedSeats(reveal, 'host')).toEqual(ownHighlights);
      }
    },
  );

  it.each([5, 6, 7, 10])('counts only recognition, not narration cues, for %i players', (count) => {
    const nights: SecrethitlerState[] = [];
    startSecrethitlerTestGame(buildSecrethitlerTestLobby(count), (state) => {
      if (state.phase.kind === 'night' && !state.isAudioPlaying) nights.push(state);
    });
    expect(nights).toHaveLength(1);
    for (const state of nights) {
      const spectator = secrethitlerTestScreen(state, null);
      expect(secrethitlerInstruction(spectator.state, spectator.viewModel)).toEqual({
        message: '等待首夜互认完成',
        action: null,
      });
      const model = roomShellModel(state, 'host');
      expect(model.step).toBe('fascistRecognition');
      expect(model.playerActions.progress).toEqual({ current: 1, total: 1, label: '坏人互认' });
      const participants = getSecrethitlerNightParticipants(state);
      for (const seat of state.livingSeats) {
        const screen = secrethitlerTestScreen(state, seat);
        const instruction = secrethitlerInstruction(screen.state, screen.viewModel);
        expect(instruction.action).toBe(participants.includes(seat) ? '查看夜间信息' : null);
        if (!participants.includes(seat)) expect(instruction.message).toContain('保持闭眼');
      }
      const first = participants[0];
      if (first === undefined) throw new Error('Missing first-night participant');
      const viewed = sendSecrethitlerSeatCommand(
        state,
        first,
        secrethitlerNightViewCommand(state, first),
      );
      const screen = secrethitlerTestScreen(viewed, first);
      const instruction = secrethitlerInstruction(screen.state, screen.viewModel);
      expect(instruction.action).toBeNull();
      expect(instruction.message).toContain('等待本步其他玩家查看');
      let closing = state;
      for (const seat of participants)
        closing = sendSecrethitlerSeatCommand(
          closing,
          seat,
          secrethitlerNightViewCommand(closing, seat),
        );
      expect(closing.phase.kind).toBe('election');
      expect(closing.pendingAudioEffects.map((effect) => effect.audioKey)).toEqual([
        'evil_close',
        'night_end',
      ]);
      expect(roomShellModel(closing, 'host').playerActions.progress).toBeNull();
      const closingView = projectSecrethitlerStateForUser(closing, 'host');
      const closingInstruction = secrethitlerInstruction(closingView, closingView.model);
      expect(closingInstruction.action).toBeNull();
      expect(closingInstruction.message).toContain('闭眼');
    }
  });

  const phases = buildSecrethitlerPhaseStates();
  it('marks a first vote pending but not the optional change after submission', () => {
    const voting = phases.get('voting');
    if (voting === undefined) throw new Error('Missing voting fixture');
    const before = roomShellModel(voting, 'host').playerActions;
    expect(before.actions.find((button) => button.key === 'game-action')).toMatchObject({
      label: '秘密投票',
      standing: 'awaited',
    });
    const voted = sendSecrethitlerSeatCommand(voting, 0, {
      actionId: secrethitlerActionId(voting),
      type: 'secrethitler.government.castVote',
      vote: 'ja',
    });
    const after = roomShellModel(voted, 'host').playerActions;
    expect(after.actions.find((button) => button.key === 'game-action')).toMatchObject({
      label: '修改选票',
      standing: 'available',
    });
  });

  it('keeps the action entry pressable while a room command runs: it only opens the sheet', () => {
    const voting = phases.get('voting');
    if (voting === undefined) throw new Error('Missing voting fixture');
    const entry = roomShellModel(voting, 'host').playerActions.actions.find(
      (button) => button.key === 'game-action',
    );
    expect(roomKeyState(entry, { inFlight: true, pendingKey: 'other-command' })?.kind).toBe(
      'ready',
    );
  });

  // Design A8: the record cell waits for the first settled government.
  it('leaves the record out of the lookup bar until the first government settled', () => {
    const election = phases.get('election');
    const ended = phases.get('ended');
    if (election === undefined || ended === undefined) throw new Error('Missing phase fixture');
    for (const audience of ['host', 'seated', 'spectator'] as const) {
      expect(projectedLookupSlots(roomShellModel(election, audience))).not.toContain('record');
    }
    expect(projectedLookupSlots(roomShellModel(ended, 'spectator'))).toContain('record');
  });

  it('fails fast when the ended game has no review entry', () => {
    const ended = phases.get('ended');
    if (ended === undefined) throw new Error('Missing phase fixture');
    expect(() => roomShellModel(ended, 'seated', null, null)).toThrow(
      'Review entry missing in a phase that shows the review',
    );
  });

  it('covers exactly the engine phase list, each exempt cell with a reason', () => {
    expect(Object.keys(SECRETHITLER_GUIDANCE_MATRIX).sort()).toEqual(
      [...SECRETHITLER_PHASES].sort(),
    );
    for (const row of Object.values(SECRETHITLER_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it.each(SECRETHITLER_PHASES)('holds every viewer cell in phase %s', (phase) => {
    const state = phases.get(phase);
    if (state === undefined) throw new Error(`Real engine fixture missed ${phase}`);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      const cell = SECRETHITLER_GUIDANCE_MATRIX[phase][viewer];
      const message = roomShellModel(state, viewer).playerActions.message;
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

  it('does not offer investigation result replay after acknowledgement', () => {
    const state = phases.get('vetoResponse');
    const investigation = state?.lastInvestigation;
    if (state === undefined || investigation === null || investigation === undefined)
      throw new Error('Missing completed investigation fixture');
    const ownerSeat = investigation.presidentSeat;
    const owner = roomShellModel(
      state,
      ownerSeat === 1 ? 'seated' : 'host',
      ownerSeat >= 2 ? ownerSeat : null,
    );
    expect(
      owner.playerActions.actions.some((button) => button.key === 'investigation-result'),
    ).toBe(false);
    expect(secrethitlerTestScreen(state, ownerSeat).viewModel.myInvestigation).toBeNull();
    for (const audience of ['host', 'seated', 'spectator'] as const) {
      if (audience === 'host' && ownerSeat === 0) continue;
      if (audience === 'seated' && ownerSeat === 1) continue;
      const actions = roomShellModel(state, audience).playerActions;
      expect(actions.actions.some((button) => button.key === 'investigation-result')).toBe(false);
    }
  });
});

describe('viewing phase host line', () => {
  const SELF_HINT = '请私下查看自己的身份，等待房主开始首夜';
  const SPECTATOR_LINE = '等待玩家查看身份';
  const HOST_WAIT = '等待全员查看身份';

  function viewingState(): SecrethitlerState {
    const viewing = buildSecrethitlerPhaseStates().get('viewing');
    if (viewing === undefined) throw new Error('Missing viewing fixture');
    expect(viewing.roleViewedSeats).toEqual([]);
    return viewing;
  }

  function viewedThrough(state: SecrethitlerState, seats: readonly number[]): SecrethitlerState {
    return seats.reduce(
      (current, seat) =>
        sendSecrethitlerSeatCommand(current, seat, {
          type: 'secrethitler.role.viewed',
          gameSequence: current.gameSequence,
        }),
      state,
    );
  }

  function line(
    state: SecrethitlerState,
    audience: RoomViewerAudience,
    options: { readonly controlledSeat?: number; readonly viewer?: RoomViewer } = {},
  ): string | null {
    return roomShellModel(
      state,
      audience,
      options.controlledSeat ?? null,
      null,
      options.viewer ?? viewerFor(audience),
    ).playerActions.message;
  }

  it('uses the tally, remaining count and completion without prompting the host again', () => {
    const viewing = viewingState();
    expect(line(viewing, 'host')).toBeNull();
    const hostViewed = viewedThrough(viewing, [0]);
    expect(line(hostViewed, 'host')).toBe(`还差 ${viewing.livingSeats.length - 1} 人查看`);
    const allButOne = viewedThrough(hostViewed, viewing.livingSeats.slice(1, -1));
    expect(line(allButOne, 'host')).toBe('还差 1 人查看');
    const allViewed = viewedThrough(allButOne, viewing.livingSeats.slice(-1));
    expect(allViewed.phase.kind).toBe('viewing');
    expect(line(allViewed, 'host')).toBe('全员已查看');
    expect(line(allViewed, 'seated')).toBe('等待房主开始');
  });

  it('waits on other players after viewing and keeps the identity available for review', () => {
    const state = viewedThrough(viewingState(), [1]);
    const model = roomShellModel(state, 'seated');
    expect(model.playerActions.message).toBe(`还差 ${state.livingSeats.length - 1} 人查看`);
    expect(projectedLookupSlots(model)).toContain('identity');
    expect(line(state, 'spectator')).toBe(SPECTATOR_LINE);
  });

  it('shows no personal prompt before confirmation and preserves spectator guidance', () => {
    const viewing = viewingState();
    for (const state of [viewing, viewedThrough(viewing, [0])]) {
      expect(line(state, 'seated')).toBeNull();
      expect(line(state, 'spectator')).toBe(SPECTATOR_LINE);
    }
    expect(line(viewedThrough(viewing, viewing.livingSeats), 'spectator')).toBe(SPECTATOR_LINE);
  });

  it('reads the controlled seat like the view key, and waits for a seatless host', () => {
    const viewing = viewingState();
    const hostViewed = viewedThrough(viewing, [0]);
    expect(line(hostViewed, 'host', { controlledSeat: 2 })).toBe(SELF_HINT);
    expect(line(viewedThrough(hostViewed, [2]), 'host', { controlledSeat: 2 })).toBe(HOST_WAIT);
    const seatlessHost: RoomViewer = { userId: 'host', isHost: true, seat: null };
    expect(line(viewing, 'host', { viewer: seatlessHost })).toBe(HOST_WAIT);
    expect(
      line(viewedThrough(viewing, viewing.livingSeats), 'host', { viewer: seatlessHost }),
    ).toBeNull();
  });

  it('waits on every seat exactly while the begin key is blocked, naming what it counts', () => {
    const viewing = viewingState();
    const points = viewing.livingSeats.map((_, index) => {
      const state = viewedThrough(viewing, viewing.livingSeats.slice(0, index + 1));
      const { actions } = createSecrethitlerHostManagement({
        state: projectSecrethitlerStateForUser(state, 'host'),
        capabilities: capabilities(),
        submit: vi.fn(async () => true),
        onMusicSettings: vi.fn(),
      });
      const begin = actions.find((action) => action.key === HOST_ACTION_KEYS.startGame);
      if (begin === undefined) throw new Error('Missing begin action');
      const botMark = actions.find((action) => action.key === HOST_ACTION_KEYS.markBotsViewed);
      return { hostLine: line(state, 'host'), begin, botMark };
    });
    const viewedNoun = expectHostLineFollowsBeginKey(points, { botMark: 'shown' });
    expect(points.at(-1)?.begin.confirmation?.body).toMatch(
      new RegExp(`^全员已查看${viewedNoun}，`),
    );
  });
});
