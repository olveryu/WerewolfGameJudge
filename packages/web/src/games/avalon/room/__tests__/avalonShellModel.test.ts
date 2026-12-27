/**
 * createAvalonRoomShellModel characterization (AU-01): the assembled
 * model is pinned field by field from real engine states — a lobby with
 * bots (takeover hint live) and a started night (view-role action live).
 */
import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_NIGHT_VIEW_ACTION_KEY,
  type AvalonCommand,
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonActingView,
  getAvalonNightParticipants,
  hasViewedNightStep,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import { act, renderHook } from '@testing-library/react';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomPlayerActionModel } from '@/features/room/model/RoomPlayerActions';
import { AUDIO_WAITING_LABEL } from '@/features/room/model/RoomPlayerActions';
import { avalonViewNightCommand } from '@/test-utils/avalonState';
import { pressKeySpec, pressRoomKey, roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';
import { alertStore, dismissAlert } from '@/utils/alert';

import {
  type AvalonRoomShellModelInput,
  createAvalonRoomShellModel as assembleShell,
  deriveAvalonBottomProgress,
} from '../avalonRoomAdapter';
import { useAvalonNightInteraction } from '../hooks/useAvalonNightInteraction';
import { resolveAvalonTask } from '../policy/avalonInteractionPolicy';

function createAvalonRoomShellModel(input: AvalonRoomShellModelInput) {
  const view = input.isLobby ? null : getAvalonActingView(input.state, input.effectiveSeat);
  return assembleShell({ ...input, task: resolveAvalonTask(view) });
}

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

/** 对局记录 before the first settled proposal: declared, kept out of the lookup bar by its slot. */
const UNSETTLED_HISTORY: unknown = expect.objectContaining({
  key: 'history',
  slot: expect.objectContaining({ kind: 'record', hasSettledRecord: false }) as unknown,
});

function session(humanCount: number) {
  let commandNumber = 0;
  let nowMs = 1000;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const sendSystem = (command: AvalonCommand) => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  for (let seat = 0; seat < humanCount; seat += 1) {
    send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seat === 0 ? 'host' : `u${seat}`,
    );
  }
  if (humanCount < 5) send({ type: 'room.seat.fillBots' });
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  const settle = () => {
    const phase = state.phase;
    if ((phase.kind !== 'vote' && phase.kind !== 'quest') || phase.deadlineAt === null) return;
    nowMs = phase.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
    const result = state.phase;
    if (
      (result.kind !== 'voteResult' && result.kind !== 'questResult') ||
      result.deadlineAt === null
    )
      throw new Error('expected result countdown');
    nowMs = result.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
  };
  return {
    get state() {
      return state;
    },
    send,
    settle,
  };
}

function capabilities(overrides: Partial<RoomCapabilities> = {}): RoomCapabilities {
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
    ...overrides,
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

function baseInput(state: AvalonState, userId = 'host'): AvalonRoomShellModelInput {
  return {
    roomCode: '1234',
    commands: testKeyGroup(),
    capabilities: capabilities(),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    user: { id: 'host', avatarUrl: null },
    gachaStatus: { normalPacks: 3, goldenPacks: 2 },
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    state: projectAvalonStateForUser(state, userId),
    revision: 7,
    controlledSeat: null,
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: vi.fn(),
    seatController,
    profileSelection: null,
    onProfileClose: vi.fn(),
    onProfileLeaveSeat: vi.fn(),
    share,
    isLobby: true,
    viewer: { userId: 'host', isHost: true, seat: 0 },
    effectiveSeat: 0,
    onViewRolePress: vi.fn(),
    nightActions: [],
    nightMessage: null,
    onOpenVotePress: vi.fn(),
    onOpenQuestPress: vi.fn(),
    onPreselectTeamPress: vi.fn(),
    onProposeTeamPress: vi.fn(),
    onEarlyStrikePress: vi.fn(),
    review: null,
    strikePickMode: false,
    history: { hasSettledRecord: false, onPress: vi.fn() },
    buildHostManagement: () => null,
    releaseBot: vi.fn(),
  };
}

describe('createAvalonRoomShellModel', () => {
  it('assembles the lobby shell: header sums packs, no banner without a takeover', () => {
    const { state } = session(3);
    const input = baseInput(state);
    const model = createAvalonRoomShellModel(input);
    expect(model.roomCode).toBe('1234');
    expect(model.header.userAction?.packCount).toBe(5);
    expect(model.seats.source.count).toBe(5);
    expect(model.seats.onBotSeatLongPress).toBe(input.onBotSeatLongPress);
    expect(model.seatConfirmation).toBeNull();
    expect(model.profile).toBeNull();
    expect(model.share).toBe(share);
    expect(model.playerActions).toEqual({
      message: null,
      progress: null,
      actions: [UNSETTLED_HISTORY],
      group: null,
    });
    expect(model.controlledSeat).toBeNull();
  });

  it('exposes the current phase kind on the shell model', () => {
    const lobby = session(3);
    expect(createAvalonRoomShellModel(baseInput(lobby.state)).phase).toBe('lobby');
    const running = session(5);
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    expect(createAvalonRoomShellModel(baseInput(running.state)).phase).toBe('viewing');
  });

  it('exposes the night step on the shell model only during the night phase', () => {
    const running = session(5);
    expect(createAvalonRoomShellModel(baseInput(running.state)).step).toBeNull();
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    expect(createAvalonRoomShellModel(baseInput(running.state)).step).toBeNull();
    for (let seat = 0; seat < 5; seat += 1) {
      running.send(
        { type: 'avalon.role.viewed', gameSequence: running.state.gameSequence },
        seat === 0 ? 'host' : `u${seat}`,
      );
    }
    running.send({ type: 'avalon.game.begin', gameSequence: 1 });
    expect(running.state.phase.kind).toBe('night');
    expect(createAvalonRoomShellModel(baseInput(running.state)).step).toBe('evilReveal');
  });

  it('shows 等待房主分配角色 to a seated non-host in the lobby', () => {
    const { state } = session(5);
    const model = createAvalonRoomShellModel({
      ...baseInput(state, 'u2'),
      viewer: { userId: 'u2', isHost: false, seat: 2 },
      effectiveSeat: 2,
    });
    expect(model.playerActions).toEqual({
      message: '等待房主分配角色',
      progress: null,
      actions: [UNSETTLED_HISTORY],
      group: null,
    });
    expect(model.controlledSeat).toBeNull();
  });

  it('changes from tally to remaining count and keeps the viewed card available', () => {
    const running = session(5);
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    const input = {
      ...baseInput(running.state, 'u2'),
      isLobby: false,
      viewer: { userId: 'u2', isHost: false, seat: 2 },
      effectiveSeat: 2,
    } satisfies AvalonRoomShellModelInput;
    const before = createAvalonRoomShellModel(input);
    expect(before.playerActions.message).toBeNull();
    expect(before.playerActions.actions.find((action) => action.key === 'viewRole')).toMatchObject({
      standing: 'awaited',
      slot: { kind: 'identity' },
    });

    running.send({ type: 'avalon.role.viewed', gameSequence: running.state.gameSequence }, 'u2');
    const after = createAvalonRoomShellModel({
      ...input,
      state: projectAvalonStateForUser(running.state, 'u2'),
    });
    expect(after.playerActions.message).toBe('还差 4 人查看');
    expect(after.playerActions.actions.find((action) => action.key === 'viewRole')).toMatchObject({
      standing: 'available',
    });
  });

  it('adds the always-on view-role action once the game is running', () => {
    const running = session(5);
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    const onViewRolePress = vi.fn();
    const model = createAvalonRoomShellModel({
      ...baseInput(running.state),
      isLobby: false,
      onViewRolePress,
    });
    const viewRole = model.playerActions.actions.find((action) => action.key === 'viewRole');
    expect(viewRole).toMatchObject({
      label: '查看身份',
      slot: { kind: 'identity' },
      press: { kind: 'open' },
      testID: TESTIDS.roomViewIdentityButton,
    });
    if (roomKeyState(viewRole)?.kind === 'ready') pressRoomKey(viewRole);
    expect(onViewRolePress).toHaveBeenCalledTimes(1);
  });

  it('holds the night step while audio plays and forwards it once the narration is acked', async () => {
    const running = session(5);
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    for (let seat = 0; seat < 5; seat += 1) {
      running.send(
        { type: 'avalon.role.viewed', gameSequence: running.state.gameSequence },
        seat === 0 ? 'host' : `u${seat}`,
      );
    }
    running.send({ type: 'avalon.game.begin', gameSequence: 1 });
    const evilSeat = evilSeats(running).find((seat) =>
      getAvalonNightParticipants(running.state.roles, 'evilReveal').includes(seat),
    );
    if (evilSeat === undefined) throw new Error('expected an evilReveal participant');
    // The shared narration lock holds the view key while the opening narration plays.
    expect(running.state.isAudioPlaying).toBe(true);
    const held = renderNightInteraction(running.state, evilSeat).interaction;
    expect(held.actions.map((action) => roomKeyState(action))).toEqual([
      { kind: 'blocked', reason: AUDIO_WAITING_LABEL },
    ]);
    const playing = running.state;
    running.send({ type: 'avalon.audio.ack', audioBatchId: running.state.audioBatchId }, 'host');
    expect(running.state.isAudioPlaying).toBe(false);
    const { interaction, night, submit } = renderNightInteraction(running.state, evilSeat);
    const nightInput = {
      ...baseInput(running.state, seatUser(evilSeat)),
      isLobby: false,
      viewer: {
        userId: seatUser(evilSeat),
        isHost: evilSeat === 0,
        seat: evilSeat,
      },
      effectiveSeat: evilSeat,
      nightActions: interaction.actions,
      nightMessage: interaction.message,
    };
    const during = createAvalonRoomShellModel(nightInput);
    expect(during.playerActions.actions.map((action) => action.key)).toEqual([
      AVALON_NIGHT_VIEW_ACTION_KEY,
      'viewRole',
      'history',
    ]);
    expect(during.playerActions.message).toBe('请点击「查看坏人互认」');
    const viewNight = findStageAction(during.playerActions, AVALON_NIGHT_VIEW_ACTION_KEY);
    expect(viewNight).toMatchObject({
      label: '查看坏人互认',
      press: { kind: 'open' },
      testID: TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY),
    });
    // The night step progress rides the bottom model during the night.
    expect(during.playerActions.progress).toEqual(deriveAvalonBottomProgress(nightInput.state));
    expect(during.playerActions.progress).not.toBeNull();

    // 先问 → 内容 → 知道了: the content keeps its step title and sentence,
    // and only 知道了 submits the view for the current step.
    act(() => pressRoomKey(viewNight));
    const question = night.current.interaction;
    expect(question).toMatchObject({
      kind: 'confirm',
      title: '查看坏人互认？',
      confirmLabel: '查看',
    });
    if (question?.kind !== 'confirm') throw new Error('expected the view question');
    await act(() => pressKeySpec(question.confirmKey));
    const notice = night.current.interaction;
    expect(notice).toMatchObject({ kind: 'notice', title: '坏人互认' });
    if (notice?.kind !== 'notice') throw new Error('expected the night notice');
    expect(notice.text).toMatch(/^你看到的坏人同伴：/);
    expect(notice.recognition?.people.map((person) => person.seat)).toEqual(
      running.state.nightInfo.evilPeers[evilSeat],
    );
    for (const person of notice.recognition?.people ?? [])
      expect(person).not.toHaveProperty('identity');
    expect(submit).not.toHaveBeenCalled();
    await act(() => pressKeySpec(notice.acknowledgeKey));
    expect(submit).toHaveBeenCalledWith(
      '查看夜间信息',
      avalonViewNightCommand(running.state),
      expect.objectContaining({ controlledSeat: null, durable: true }),
    );

    for (const state of [playing, running.state]) {
      for (const mySeat of [0, 1, null]) {
        const model = createAvalonRoomShellModel({
          ...baseInput(state, mySeat === null ? 'spectator' : seatUser(mySeat)),
          isLobby: false,
          viewer: {
            userId: mySeat === null ? 'spectator' : seatUser(mySeat),
            isHost: mySeat === 0,
            seat: mySeat,
          },
          effectiveSeat: mySeat,
        });
        expect(model.isAudioPlaying).toBe(state.isAudioPlaying);
      }
    }
  });

  it('rejects a night view sent while the narration is still queued', () => {
    const running = session(5);
    running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    for (let seat = 0; seat < 5; seat += 1) {
      running.send(
        { type: 'avalon.role.viewed', gameSequence: running.state.gameSequence },
        seat === 0 ? 'host' : `u${seat}`,
      );
    }
    running.send({ type: 'avalon.game.begin', gameSequence: 1 });
    // The opening narration is queued and playing; nobody has acked yet.
    expect(running.state.isAudioPlaying).toBe(true);
    const evilSeat = evilSeats(running).find((seat) =>
      getAvalonNightParticipants(running.state.roles, 'evilReveal').includes(seat),
    );
    if (evilSeat === undefined) throw new Error('expected an evilReveal participant');
    expect(() => running.send(avalonViewNightCommand(running.state), seatUser(evilSeat))).toThrow(
      'rejected: avalon_audio_playing',
    );
    expect(hasViewedNightStep(running.state, 'evilReveal', evilSeat)).toBe(false);
  });
});

const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

/** Starts a five-human game and walks it through viewing + night into nominate. */
function daytimeSession() {
  const running = session(5);
  running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 5; seat += 1) {
    running.send(
      { type: 'avalon.role.viewed', gameSequence: running.state.gameSequence },
      seatUser(seat),
    );
  }
  running.send({ type: 'avalon.game.begin', gameSequence: 1 });
  if (running.state.isAudioPlaying)
    running.send({ type: 'avalon.audio.ack', audioBatchId: running.state.audioBatchId }, 'host');
  for (const step of ['evilReveal', 'merlinReveal', 'percivalReveal'] as const) {
    if (running.state.phase.kind !== 'night') break;
    for (const seat of getAvalonNightParticipants(running.state.roles, step)) {
      running.send(avalonViewNightCommand(running.state), seatUser(seat));
    }
    if (running.state.isAudioPlaying)
      running.send({ type: 'avalon.audio.ack', audioBatchId: running.state.audioBatchId }, 'host');
  }
  if (running.state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
  return running;
}

type RunningSession = ReturnType<typeof daytimeSession>;

/**
 * Nine-human game walked into nominate. The lady of the lake only exists in
 * 9/10-player games (engine rule), so lady assertions need this table size.
 */
function ninePlayerDaytimeSession(): RunningSession {
  let commandNumber = 0;
  let nowMs = 1000;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 9 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  const sendSystem = (command: AvalonCommand) => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  for (let seat = 0; seat < 9; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 9; seat += 1) {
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
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  const settle = () => {
    const phase = state.phase;
    if ((phase.kind !== 'vote' && phase.kind !== 'quest') || phase.deadlineAt === null) return;
    nowMs = phase.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
    const result = state.phase;
    if (
      (result.kind !== 'voteResult' && result.kind !== 'questResult') ||
      result.deadlineAt === null
    )
      throw new Error('expected result countdown');
    nowMs = result.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
  };
  return {
    get state() {
      return state;
    },
    send,
    settle,
  };
}

function shellFor(
  running: RunningSession,
  seat: number,
  overrides: Partial<AvalonRoomShellModelInput> = {},
) {
  const model = createAvalonRoomShellModel({
    ...baseInput(running.state, seatUser(seat)),
    isLobby: false,
    viewer: { userId: seatUser(seat), isHost: seat === 0, seat },
    effectiveSeat: seat,
    ...overrides,
  });
  return model.playerActions;
}

afterEach(() => {
  const alert = alertStore.getSnapshot();
  if (alert !== null) dismissAlert(alert.generation);
});

/** Renders the real night step hook for `seat` and returns its interaction. */
function renderNightInteraction(state: AvalonState, seat: number) {
  const submit = vi.fn().mockResolvedValue(true);
  const view = projectAvalonStateForUser(state, seatUser(seat));
  const { result } = renderHook(() =>
    useAvalonNightInteraction({
      state: view,
      viewModel: view,
      userId: seatUser(seat),
      roomId: 'room-1',
      effectiveSeat: seat,
      controlledSeat: null,
      submit,
      commands: testKeyGroup(),
      connection: { status: { kind: 'live' }, pendingDurableCount: 0 },
      narration: { isAudioPlaying: state.isAudioPlaying, isResumeDue: false },
    }),
  );
  return { interaction: result.current, night: result, submit };
}

/** Finds a player action by its stable key. */
function findStageAction(bottom: RoomPlayerActionModel, key: string) {
  return bottom.actions.find((action) => action.key === key);
}

function roleSeat(running: RunningSession, roleId: string): number {
  const entry = Object.entries(running.state.roles).find(([, id]) => id === roleId);
  if (!entry) throw new Error(`role ${roleId} not dealt`);
  return Number(entry[0]);
}

function evilSeats(running: RunningSession): number[] {
  return Object.entries(running.state.roles)
    .filter(([, id]) => ['assassin', 'morgana', 'mordred', 'oberon', 'minion'].includes(id))
    .map(([seat]) => Number(seat));
}

/** Plays one quest round to completion: leader proposes, all approve, team plays, countdown settles. */
function playQuestRound(running: RunningSession, failSeats: ReadonlySet<number> = new Set()) {
  const state = running.state;
  if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
  const leader = state.leaderSeat;
  const required = state.phase.requiredSize;
  const playerCount = state.config.numberOfPlayers;
  const team: number[] = [leader];
  for (let seat = 0; team.length < required; seat += 1) {
    if (!team.includes(seat)) team.push(seat);
  }
  running.send(
    { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
    seatUser(leader),
  );
  running.send(
    { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
    seatUser(leader),
  );
  for (let seat = 0; seat < playerCount; seat += 1) {
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(seat),
    );
  }
  running.settle();
  if (running.state.phase.kind !== 'quest') throw new Error('expected quest phase');
  for (const seat of team) {
    running.send(
      {
        actionId: avalonActionId(running.state),
        type: 'avalon.quest.play',
        play: failSeats.has(seat) ? 'fail' : 'success',
      },
      seatUser(seat),
    );
  }
  running.settle();
  return team;
}

/** Completes the lady check when the lady phase is showing; returns holder + target. */
function completeLadyIfPresent(running: RunningSession) {
  if (running.state.phase.kind !== 'lady') return null;
  const { holderSeat, examinedSeats } = running.state.phase;
  const seats = Array.from({ length: running.state.config.numberOfPlayers }, (_, seat) => seat);
  const target = seats.find((seat) => seat !== holderSeat && !examinedSeats.includes(seat));
  if (target === undefined) throw new Error('no eligible lady target');
  running.send(
    { actionId: avalonActionId(running.state), type: 'avalon.lady.check', seat: target },
    seatUser(holderSeat),
  );
  running.send(
    { actionId: avalonActionId(running.state), type: 'avalon.lady.acknowledge' },
    seatUser(holderSeat),
  );
  return { holderSeat, target };
}

describe('createAvalonRoomShellModel — daytime bottom actions', () => {
  it('nominate: two-stage buttons driven by the server preselect record', () => {
    const running = daytimeSession();
    const leader = running.state.leaderSeat;
    const onPreselectTeamPress = vi.fn();
    const onProposeTeamPress = vi.fn();
    const empty = shellFor(running, leader, { onPreselectTeamPress, onProposeTeamPress });
    expect(empty.message).toBe('请选择 2 名队员');
    // 未预选时主按钮是「预选队伍」，只负责打开 modal（满员门在 modal
    // 确认按钮上），草稿为空也不禁用；最终队伍按钮在预选回声到之前不存在。
    const preselect = findStageAction(empty, 'preselectTeam');
    expect(preselect).toMatchObject({
      label: '预选队伍',
      press: { kind: 'open' },
      standing: 'awaited',
      testID: 'avalon-nominate-preselect',
    });
    expect(findStageAction(empty, 'proposeTeam')).toBeUndefined();
    if (roomKeyState(preselect)?.kind === 'ready') pressRoomKey(preselect);
    expect(onPreselectTeamPress).toHaveBeenCalledTimes(1);
    // 预选回声到后主按钮翻成「最终队伍」，预选按钮消失（这笔是造回声用的
    // 引擎前置，不是按钮门禁）。
    running.send(
      {
        actionId: avalonActionId(running.state),
        type: 'avalon.team.preselect',
        seats: [leader, (leader + 1) % 5],
      },
      seatUser(leader),
    );
    const preselected = shellFor(running, leader, { onPreselectTeamPress, onProposeTeamPress });
    expect(preselected.message).toBe('请确认最终队伍');
    expect(findStageAction(preselected, 'preselectTeam')).toBeUndefined();
    const final = findStageAction(preselected, 'proposeTeam');
    expect(final).toMatchObject({
      label: '最终队伍',
      press: { kind: 'open' },
      standing: 'awaited',
      testID: 'avalon-nominate-submit',
    });
    if (roomKeyState(final)?.kind === 'ready') pressRoomKey(final);
    expect(onProposeTeamPress).toHaveBeenCalledTimes(1);
  });

  it('nominate: a non-leader waits and gets no propose button', () => {
    const running = daytimeSession();
    const leader = running.state.leaderSeat;
    const other = (leader + 1) % 5;
    const bottom = shellFor(running, other);
    expect(bottom.message).toBe('等待队长预选');
    expect(findStageAction(bottom, 'proposeTeam')).toBeUndefined();
    expect(findStageAction(bottom, 'preselectTeam')).toBeUndefined();
    // 预选后非组队者只收到状态宣告，仍无操作按钮。
    running.send(
      {
        actionId: avalonActionId(running.state),
        type: 'avalon.team.preselect',
        seats: [leader, (leader + 1) % 5],
      },
      seatUser(leader),
    );
    const afterPreselect = shellFor(running, other);
    expect(afterPreselect.message).toBe('等待队长确认最终队伍');
    expect(findStageAction(afterPreselect, 'proposeTeam')).toBeUndefined();
    expect(findStageAction(afterPreselect, 'preselectTeam')).toBeUndefined();
  });

  it('early strike: only the assassin carries the strike button during the day', () => {
    const running = daytimeSession();
    const assassin = roleSeat(running, 'assassin');
    const onEarlyStrikePress = vi.fn();
    const assassinBottom = shellFor(running, assassin, { onEarlyStrikePress });
    const strike = findStageAction(assassinBottom, 'earlyStrike');
    expect(strike).toMatchObject({
      label: '刺杀',
      press: { kind: 'open' },
      testID: 'avalon-early-strike',
    });
    expect(strike).toMatchObject({ category: 'player', press: { kind: 'open' } });
    if (roomKeyState(strike)?.kind === 'ready') pressRoomKey(strike);
    expect(onEarlyStrikePress).toHaveBeenCalledTimes(1);
    const merlinBottom = shellFor(running, roleSeat(running, 'merlin'));
    expect(findStageAction(merlinBottom, 'earlyStrike')).toBeUndefined();
  });

  it('early strike pick mode: only the message asks for a seat; the keys stay for the shared zone', () => {
    const running = daytimeSession();
    const assassin = roleSeat(running, 'assassin');
    const idle = shellFor(running, assassin);
    const picking = shellFor(running, assassin, { strikePickMode: true });
    expect(picking.message).toBe('请选择要提前刺杀的玩家。刺中梅林坏人直接获胜，刺错好人直接获胜');
    // The selecting interaction replaces this step's keys in the zone (RoomActionZone), not here.
    expect(picking.actions.map((action) => action.key)).toEqual(
      idle.actions.map((action) => action.key),
    );
  });

  it('vote: voters get the open button and no sentence until the armed countdown', () => {
    const running = daytimeSession();
    const leader = running.state.leaderSeat;
    const team = [leader, (leader + 1) % 5];
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
      seatUser(leader),
    );
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
      seatUser(leader),
    );
    const voter = leader;
    const onOpenVotePress = vi.fn();
    const before = shellFor(running, voter, { onOpenVotePress });
    const open = findStageAction(before, 'openVote');
    expect(open).toMatchObject({
      label: '去投票',
      press: { kind: 'open' },
      standing: 'awaited',
      testID: 'avalon-vote-open',
    });
    if (roomKeyState(open)?.kind === 'ready') pressRoomKey(open);
    expect(onOpenVotePress).toHaveBeenCalledTimes(1);
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(voter),
    );
    const cast = shellFor(running, voter);
    expect(findStageAction(cast, 'openVote')).toMatchObject({
      label: '修改投票',
      standing: 'available',
    });
    // The cast count is the summary bar's progress, not the voter's sentence.
    expect(cast.message).toBeNull();
    for (let seat = 0; seat < 5; seat += 1) {
      if (seat !== voter)
        running.send(
          { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
          seatUser(seat),
        );
    }
    if (running.state.phase.kind !== 'vote' || running.state.phase.deadlineAt === null) {
      throw new Error('expected the armed vote phase');
    }
    expect(shellFor(running, voter).message).toBeNull();
  });

  it('quest: only team members get the play button, and no card content ever leaks', () => {
    const running = daytimeSession();
    const leader = running.state.leaderSeat;
    const evil = evilSeats(running).find((seat) => seat !== leader);
    if (evil === undefined) throw new Error('expected an evil seat besides the leader');
    const team = [leader, evil];
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
      seatUser(leader),
    );
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
      seatUser(leader),
    );
    for (let seat = 0; seat < 5; seat += 1) {
      running.send(
        { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
        seatUser(seat),
      );
    }
    running.settle();
    const outsider = [0, 1, 2, 3, 4].find((seat) => !team.includes(seat));
    if (outsider === undefined) throw new Error('expected a non-team seat');
    const outsiderBottom = shellFor(running, outsider);
    expect(findStageAction(outsiderBottom, 'openQuest')).toBeUndefined();
    expect(outsiderBottom.message).toBe('等待队员出牌…');
    const memberBottom = shellFor(running, evil);
    expect(findStageAction(memberBottom, 'openQuest')).toMatchObject({
      label: '去出牌',
      standing: 'awaited',
      testID: 'avalon-quest-open',
    });
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.quest.play', play: 'fail' },
      seatUser(evil),
    );
    const played = shellFor(running, evil);
    expect(findStageAction(played, 'openQuest')).toMatchObject({
      label: '修改出牌',
      standing: 'available',
    });
    expect(played.message).toBeNull();
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.quest.play', play: 'success' },
      seatUser(leader),
    );
    if (running.state.phase.kind !== 'quest' || running.state.phase.deadlineAt === null) {
      throw new Error('expected the armed quest phase');
    }
    expect(shellFor(running, evil).message).toBeNull();
    expect(shellFor(running, outsider).message).toBeNull();
  });

  it('lady: holder sees the result, target waits, and the result remains private', () => {
    const running = ninePlayerDaytimeSession();
    playQuestRound(running);
    playQuestRound(running);
    if (running.state.phase.kind !== 'lady') throw new Error('expected the lady phase');
    const { holderSeat, examinedSeats } = running.state.phase;
    const holderBottom = shellFor(running, holderSeat);
    expect(holderBottom.message).toBe('请选择要查验的玩家。只能看到阵营：好人或坏人');
    const seats = Array.from({ length: 9 }, (_, seat) => seat);
    const target = seats.find((seat) => seat !== holderSeat && !examinedSeats.includes(seat));
    if (target === undefined) throw new Error('no eligible lady target');
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.lady.check', seat: target },
      seatUser(holderSeat),
    );
    const targetBottom = shellFor(running, target);
    expect(targetBottom.message).toContain('等待持有人确认结果');
    expect(findStageAction(targetBottom, 'ladyAcknowledge')).toBeUndefined();
    expect(findStageAction(shellFor(running, holderSeat), 'ladyResult')).toBeUndefined();
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.lady.acknowledge' },
      seatUser(holderSeat),
    );
    const holderAfter = shellFor(running, holderSeat);
    expect(findStageAction(holderAfter, 'ladyResult')).toBeUndefined();
    const targetAfter = shellFor(running, target);
    expect(findStageAction(targetAfter, 'ladyResult')).toBeUndefined();
  });

  it('assassin: the assassin picks, evil waits to confer, good waits in the dark', () => {
    const running = daytimeSession();
    playQuestRound(running);
    playQuestRound(running);
    completeLadyIfPresent(running);
    playQuestRound(running);
    completeLadyIfPresent(running);
    if (running.state.phase.kind !== 'assassin') throw new Error('expected the assassin phase');
    const assassin = roleSeat(running, 'assassin');
    expect(shellFor(running, assassin).message).toBe(
      '请选择要指认为梅林的玩家。指认正确坏人获胜，指认错误好人直接获胜',
    );
    const otherEvil = evilSeats(running).find((seat) => seat !== assassin);
    if (otherEvil === undefined) throw new Error('expected a second evil seat');
    expect(shellFor(running, otherEvil).message).toBe('坏人商量时间（线下口头），等待刺客指认。');
    expect(shellFor(running, roleSeat(running, 'merlin')).message).toBe('坏人正在商量刺杀目标…');
  });
});

/** Reads the current phase across a function boundary (no narrowing). */
function currentPhase(running: RunningSession): AvalonState['phase'] {
  return running.state.phase;
}

/** Walks a five-human game into the first night step (evilReveal). */
function nightSession() {
  const running = session(5);
  running.send({ type: 'avalon.roles.assign', gameSequence: 0 });
  for (let seat = 0; seat < 5; seat += 1) {
    running.send(
      { type: 'avalon.role.viewed', gameSequence: running.state.gameSequence },
      seatUser(seat),
    );
  }
  running.send({ type: 'avalon.game.begin', gameSequence: 1 });
  if (running.state.isAudioPlaying)
    running.send({ type: 'avalon.audio.ack', audioBatchId: running.state.audioBatchId }, 'host');
  if (running.state.phase.kind !== 'night') throw new Error('expected night phase');
  return running;
}

describe('createAvalonRoomShellModel — PR-B waiting messages', () => {
  it('night: non-participants and confirmed participants wait on the step, pending participants act', () => {
    const running = nightSession();
    const participants = getAvalonNightParticipants(running.state.roles, 'evilReveal');
    const nonParticipant = [0, 1, 2, 3, 4].find((seat) => !participants.includes(seat));
    if (nonParticipant === undefined) throw new Error('expected a non-participant seat');
    expect(shellFor(running, nonParticipant).message).toBe('等待本步玩家确认');
    const pending = participants[0];
    if (pending === undefined) throw new Error('expected a participant seat');
    const { interaction } = renderNightInteraction(running.state, pending);
    const pendingShell = shellFor(running, pending, {
      nightActions: interaction.actions,
      nightMessage: interaction.message,
    });
    expect(pendingShell.message).toBe('请点击「查看坏人互认」');
    expect(findStageAction(pendingShell, AVALON_NIGHT_VIEW_ACTION_KEY)).toBeDefined();
    running.send(avalonViewNightCommand(running.state), seatUser(pending));
    const viewed = renderNightInteraction(running.state, pending).interaction;
    expect(viewed.actions).toEqual([]);
    const confirmedShell = shellFor(running, pending, {
      nightActions: viewed.actions,
      nightMessage: viewed.message,
    });
    expect(confirmedShell.message).toBe('等待本步玩家确认');
    expect(findStageAction(confirmedShell, AVALON_NIGHT_VIEW_ACTION_KEY)).toBeUndefined();
  });

  it('vote: seated voters get no sentence whether or not they voted', () => {
    const running = daytimeSession();
    if (running.state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
    const leader = running.state.leaderSeat;
    const required = running.state.phase.requiredSize;
    const team: number[] = [leader];
    for (let seat = 0; team.length < required; seat += 1) {
      if (!team.includes(seat)) team.push(seat);
    }
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
      seatUser(leader),
    );
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
      seatUser(leader),
    );
    if (currentPhase(running).kind !== 'vote') throw new Error('expected vote phase');
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(1),
    );
    expect(shellFor(running, 1).message).toBeNull();
    expect(shellFor(running, 2).message).toBeNull();
  });

  it('lady: bystanders read the public process before and after the target is chosen', () => {
    const running = ninePlayerDaytimeSession();
    playQuestRound(running);
    completeLadyIfPresent(running);
    playQuestRound(running);
    if (running.state.phase.kind !== 'lady') throw new Error('expected lady phase');
    const { holderSeat, examinedSeats } = running.state.phase;
    const seats = Array.from({ length: 9 }, (_, seat) => seat);
    const bystander = seats.find((seat) => seat !== holderSeat);
    if (bystander === undefined) throw new Error('expected a bystander seat');
    expect(shellFor(running, bystander).message).toBe(
      `${holderSeat + 1} 号 · P${holderSeat} 正在选择查验对象`,
    );
    const target = seats.find((seat) => seat !== holderSeat && !examinedSeats.includes(seat));
    if (target === undefined) throw new Error('expected an eligible lady target');
    running.send(
      { actionId: avalonActionId(running.state), type: 'avalon.lady.check', seat: target },
      seatUser(holderSeat),
    );
    const other = seats.find((seat) => seat !== holderSeat && seat !== target);
    if (other === undefined) throw new Error('expected another bystander seat');
    expect(shellFor(running, other).message).toBe(
      `${holderSeat + 1} 号 · P${holderSeat} 已选择查验 ${target + 1} 号 · P${target}，等待持有人确认结果`,
    );
  });

  it('ended: seated non-host players wait on the host, the host gets no wait sentence', () => {
    const running = daytimeSession();
    for (let round = 0; round < 5 && running.state.phase.kind !== 'ended'; round += 1) {
      if (running.state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
      const leader = running.state.leaderSeat;
      const required = running.state.phase.requiredSize;
      const evils = evilSeats(running);
      const evilOnTeam = evils.find((seat) => seat !== leader) ?? evils[0];
      if (evilOnTeam === undefined) throw new Error('expected an evil seat');
      const team: number[] = [leader];
      if (!team.includes(evilOnTeam)) team.push(evilOnTeam);
      for (let seat = 0; team.length < required; seat += 1) {
        if (!team.includes(seat)) team.push(seat);
      }
      running.send(
        { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
        seatUser(leader),
      );
      running.send(
        { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
        seatUser(leader),
      );
      for (let seat = 0; seat < 5; seat += 1) {
        running.send(
          { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
          seatUser(seat),
        );
      }
      running.settle();
      if (currentPhase(running).kind !== 'quest') throw new Error('expected quest phase');
      for (const seat of team) {
        running.send(
          {
            actionId: avalonActionId(running.state),
            type: 'avalon.quest.play',
            play: seat === evilOnTeam ? 'fail' : 'success',
          },
          seatUser(seat),
        );
      }
      running.settle();
    }
    if (running.state.phase.kind !== 'ended') throw new Error('expected ended phase');
    const review = { isEnabled: true, onPress: vi.fn() } as const;
    expect(shellFor(running, 2, { review }).message).toBe('等待房主操作');
    expect(shellFor(running, 0, { review }).message).toBeNull();
  });

  it('ended: every viewer, the host included, gets the review in the lookup bar', () => {
    const running = daytimeSession();
    for (let round = 0; round < 5 && running.state.phase.kind !== 'ended'; round += 1) {
      if (running.state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
      const leader = running.state.leaderSeat;
      const required = running.state.phase.requiredSize;
      const evils = evilSeats(running);
      const evilOnTeam = evils.find((seat) => seat !== leader) ?? evils[0];
      if (evilOnTeam === undefined) throw new Error('expected an evil seat');
      const team: number[] = [leader];
      if (!team.includes(evilOnTeam)) team.push(evilOnTeam);
      for (let seat = 0; team.length < required; seat += 1) {
        if (!team.includes(seat)) team.push(seat);
      }
      running.send(
        { actionId: avalonActionId(running.state), type: 'avalon.team.preselect', seats: team },
        seatUser(leader),
      );
      running.send(
        { actionId: avalonActionId(running.state), type: 'avalon.team.propose', seats: team },
        seatUser(leader),
      );
      for (let seat = 0; seat < 5; seat += 1) {
        running.send(
          { actionId: avalonActionId(running.state), type: 'avalon.team.vote', vote: 'approve' },
          seatUser(seat),
        );
      }
      running.settle();
      if (currentPhase(running).kind !== 'quest') throw new Error('expected quest phase');
      for (const seat of team) {
        running.send(
          {
            actionId: avalonActionId(running.state),
            type: 'avalon.quest.play',
            play: seat === evilOnTeam ? 'fail' : 'success',
          },
          seatUser(seat),
        );
      }
      running.settle();
    }
    if (running.state.phase.kind !== 'ended') throw new Error('expected ended phase');
    const openReview = vi.fn();
    const hostBottom = shellFor(running, 0, { review: { isEnabled: true, onPress: openReview } });
    expect(hostBottom.actions.find((action) => action.key === 'review')?.slot?.kind).toBe('review');
    const bottom = shellFor(running, 2, { review: { isEnabled: true, onPress: openReview } });
    const review = findStageAction(bottom, 'review');
    expect(review).toMatchObject({
      label: '本局复盘',
      audience: 'anyone',
      category: 'resource',
      press: { kind: 'open' },
      testID: 'room-review-open',
    });
    if (roomKeyState(review)?.kind === 'ready') pressRoomKey(review);
    expect(openReview).toHaveBeenCalledTimes(1);
    expect(() => shellFor(running, 2)).toThrow(
      'Review entry missing in a phase that shows the review',
    );
  });
});
