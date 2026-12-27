/**
 * Avalon guidance matrix: every (phase × viewer) cell declared in
 * avalonGuidanceMatrix.ts is held true against the real shell model,
 * with states produced by the real engine (never hand-assembled).
 * Cell semantics: the phase's entry state, before the viewer acts.
 */
import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  AVALON_PHASES,
  type AvalonCommand,
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';

import type { RoomSeatController } from '@/features/room/controllers/useRoomSeatController';
import { HOST_ACTION_KEYS } from '@/features/room/model/hostManagementActions';
import type { RoomCapabilities } from '@/features/room/model/RoomCapabilities';
import {
  createBotTakeoverCapability,
  createRoomSetupCapabilities,
} from '@/features/room/model/RoomCapabilities';
import { avalonViewNightCommand } from '@/test-utils/avalonState';
import { expectZoneHierarchy, projectedLookupSlots } from '@/test-utils/expectZoneHierarchy';
import { roomKeyState, testKeyGroup } from '@/test-utils/keyGroup';
import { expectHostLineFollowsBeginKey } from '@/test-utils/viewingHostLine';

import { AVALON_GUIDANCE_MATRIX } from '../avalonGuidanceMatrix';
import {
  type AvalonRoomShellModelInput,
  createAvalonHostManagement,
  createAvalonRoomShellModel,
  hasAvalonSettledRecord,
} from '../avalonRoomAdapter';
import { resolveAvalonTask } from '../policy/avalonInteractionPolicy';

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);

/** Reads the phase kind through a call so TS narrowing never goes stale across sends. */
const phaseKind = (s: Session): AvalonState['phase']['kind'] => s.state.phase.kind;

interface Session {
  readonly state: AvalonState;
  send(command: AvalonPublicCommand, userId?: string): void;
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  settle(): void;
}

/** `humanSeats` seats are taken by people (seat 0 is the host); the host fills the rest with bots. */
function session(playerCount: 5 | 9, humanSeats: number = playerCount): Session {
  let commandNumber = 0;
  let nowMs = 1000;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: playerCount },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const apply = (command: AvalonPublicCommand, userId: string): boolean => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') return false;
    state = decision.events.reduce(avalonEngine.evolve, state);
    return true;
  };
  const applySystem = (command: AvalonCommand): boolean => {
    const context: CommandContext = {
      actor: { kind: 'system', effectId: 'effect:1' },
      controlledSeat: null,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') return false;
    state = decision.events.reduce(avalonEngine.evolve, state);
    return true;
  };
  for (let seat = 0; seat < humanSeats; seat += 1) {
    const ok = apply(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seatUser(seat),
    );
    if (!ok) throw new Error(`seat ${seat} take rejected`);
  }
  if (humanSeats < playerCount && !apply({ type: 'room.seat.fillBots' }, 'host')) {
    throw new Error('rejected: room.seat.fillBots');
  }
  return {
    get state() {
      return state;
    },
    send(command, userId = 'host') {
      if (!apply(command, userId)) throw new Error(`rejected: ${command.type}`);
    },
    settle() {
      const phase = state.phase;
      if ((phase.kind !== 'vote' && phase.kind !== 'quest') || phase.deadlineAt === null) {
        throw new Error('expected an armed vote or quest countdown');
      }
      nowMs = phase.deadlineAt;
      if (!applySystem({ type: 'avalon.phase.settleExpired' })) {
        throw new Error('rejected: avalon.phase.settleExpired');
      }
      const result = state.phase;
      if (
        (result.kind !== 'voteResult' && result.kind !== 'questResult') ||
        result.deadlineAt === null
      )
        throw new Error('expected result countdown');
      nowMs = result.deadlineAt;
      if (!applySystem({ type: 'avalon.phase.settleExpired' }))
        throw new Error('rejected: result settlement');
    },
  };
}

function startViewing(s: Session) {
  s.send({ type: 'avalon.roles.assign', gameSequence: 0 });
  if (s.state.phase.kind !== 'viewing') throw new Error('expected viewing');
}

function beginNight(s: Session) {
  startViewing(s);
  const count = s.state.config.numberOfPlayers;
  for (let seat = 0; seat < count; seat += 1) {
    s.send({ type: 'avalon.role.viewed', gameSequence: s.state.gameSequence }, seatUser(seat));
  }
  s.send({ type: 'avalon.game.begin', gameSequence: 1 });
  if (s.state.isAudioPlaying)
    s.send({ type: 'avalon.audio.ack', audioBatchId: s.state.audioBatchId }, 'host');
  if (s.state.phase.kind !== 'night') throw new Error('expected night');
}

function completeNight(s: Session) {
  for (const step of ['evilReveal', 'merlinReveal', 'percivalReveal'] as const) {
    if (s.state.phase.kind !== 'night') break;
    for (const seat of getAvalonNightParticipants(s.state.roles, step)) {
      s.send(avalonViewNightCommand(s.state), seatUser(seat));
    }
    if (s.state.isAudioPlaying)
      s.send({ type: 'avalon.audio.ack', audioBatchId: s.state.audioBatchId }, 'host');
  }
  if (s.state.phase.kind !== 'nominate') throw new Error('expected nominate');
}

function proposeTeam(s: Session, team: readonly number[]) {
  if (s.state.phase.kind !== 'nominate') throw new Error('expected nominate');
  const leader = s.state.leaderSeat;
  s.send(
    { actionId: avalonActionId(s.state), type: 'avalon.team.preselect', seats: [...team] },
    seatUser(leader),
  );
  s.send(
    { actionId: avalonActionId(s.state), type: 'avalon.team.propose', seats: [...team] },
    seatUser(leader),
  );
  if (phaseKind(s) !== 'vote') throw new Error('expected vote');
}

function approveTeam(s: Session) {
  const count = s.state.config.numberOfPlayers;
  for (let seat = 0; seat < count; seat += 1) {
    s.send(
      { actionId: avalonActionId(s.state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(seat),
    );
  }
  s.settle();
  if (s.state.phase.kind !== 'quest') throw new Error('expected quest');
}

function playQuestAndSettle(s: Session, team: readonly number[]) {
  for (const seat of team) {
    s.send(
      { actionId: avalonActionId(s.state), type: 'avalon.quest.play', play: 'success' },
      seatUser(seat),
    );
  }
  s.settle();
}

/** Plays one full quest round with an all-success team; returns the team used. */
function playQuestRound(s: Session): readonly number[] {
  if (s.state.phase.kind !== 'nominate') throw new Error('expected nominate');
  const required = s.state.phase.requiredSize;
  const team: number[] = [s.state.leaderSeat];
  for (let seat = 0; team.length < required; seat += 1) {
    if (!team.includes(seat)) team.push(seat);
  }
  proposeTeam(s, team);
  approveTeam(s);
  playQuestAndSettle(s, team);
  return team;
}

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

type Viewer = 'host' | 'seated' | 'spectator';

function shellModelFor(state: AvalonState, viewer: Viewer, seatedSeat = 2) {
  const isLobby = state.phase.kind === 'lobby';
  const view = projectAvalonStateForUser(
    state,
    viewer === 'seated' ? seatUser(seatedSeat) : viewer,
  );
  const base: AvalonRoomShellModelInput = {
    roomCode: '1234',
    commands: testKeyGroup(),
    capabilities: capabilities(),
    onBack: vi.fn<() => void>(),
    onTitlePress: vi.fn(),
    user: { id: 'host', avatarUrl: null },
    gachaStatus: null,
    onUserActionPress: vi.fn(),
    connection: {
      status: { kind: 'live' },
      pendingDurableCount: 0,
      onRetryNow: vi.fn(),
    },
    state: view,
    revision: 7,
    controlledSeat: null,
    seatsVisuallyDisabled: false,
    onSeatPress: vi.fn(),
    onBotSeatLongPress: vi.fn(),
    seatController,
    profileSelection: null,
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
    isLobby,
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
    // The room hook hands over a review entry once the game ended, none before.
    review: state.phase.kind === 'ended' ? { isEnabled: true, onPress: vi.fn() } : null,
    strikePickMode: false,
    // The record key shows once the first proposal settled (the shared record rule).
    history: { hasSettledRecord: hasAvalonSettledRecord(view), onPress: vi.fn() },
    buildHostManagement: () => null,
    releaseBot: vi.fn(),
  };
  const overrides: Partial<AvalonRoomShellModelInput> =
    viewer === 'host'
      ? {}
      : viewer === 'seated'
        ? {
            viewer: { userId: seatUser(seatedSeat), isHost: false, seat: seatedSeat },
            effectiveSeat: seatedSeat,
            capabilities: {
              ...capabilities(),
              canTakeOverBots: createBotTakeoverCapability(false, vi.fn()),
            },
          }
        : {
            viewer: { userId: 'spectator', isHost: false, seat: null },
            effectiveSeat: null,
            capabilities: {
              ...capabilities(),
              canTakeOverBots: createBotTakeoverCapability(false, vi.fn()),
            },
          };
  const model = createAvalonRoomShellModel({
    ...base,
    ...overrides,
    task: resolveAvalonTask(isLobby ? null : view),
  });
  expectZoneHierarchy(model, `${state.phase.kind} x ${viewer}`);
  return model;
}

function bottomMessage(state: AvalonState, viewer: Viewer, seatedSeat = 2): string | null {
  return shellModelFor(state, viewer, seatedSeat).playerActions.message;
}

function expectCell(phase: keyof typeof AVALON_GUIDANCE_MATRIX, state: AvalonState) {
  for (const viewer of ['host', 'seated', 'spectator'] as const) {
    const cell = AVALON_GUIDANCE_MATRIX[phase][viewer];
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
}

describe('AVALON_GUIDANCE_MATRIX', () => {
  it('covers exactly the engine phase list, each cell message or exempt with a reason', () => {
    expect(Object.keys(AVALON_GUIDANCE_MATRIX).sort()).toEqual([...AVALON_PHASES].sort());
    for (const row of Object.values(AVALON_GUIDANCE_MATRIX)) {
      for (const cell of Object.values(row)) {
        if (cell.kind === 'exempt') expect(cell.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it('lobby: seated players wait for the host to deal', () => {
    const s = session(5);
    expect(s.state.phase.kind).toBe('lobby');
    expectCell('lobby', s.state);
  });

  it('viewing: both participants start with the public tally', () => {
    const s = session(5);
    startViewing(s);
    expectCell('viewing', s.state);
  });

  it('night: waiting viewers are told whose confirmation is pending', () => {
    const s = session(5);
    beginNight(s);
    // The probe carries no step actions (the view action and its prompt
    // come from the step hook), so every probed seat reads the waiting
    // state the cell declares.
    if (s.state.isAudioPlaying)
      s.send({ type: 'avalon.audio.ack', audioBatchId: s.state.audioBatchId }, 'host');
    expect(s.state.phase.kind).toBe('night');
    expectCell('night', s.state);
  });

  // Design A8: the record cell waits for the first settled proposal.
  it('leaves the record out of the lookup bar until the first proposal settled', () => {
    const s = session(5);
    beginNight(s);
    completeNight(s);
    expect(hasAvalonSettledRecord(projectAvalonStateForUser(s.state, 'spectator'))).toBe(false);
    for (const viewer of ['host', 'seated', 'spectator'] as const) {
      expect(projectedLookupSlots(shellModelFor(s.state, viewer))).not.toContain('record');
    }
    proposeTeam(s, [0, 1]);
    approveTeam(s);
    expect(hasAvalonSettledRecord(projectAvalonStateForUser(s.state, 'spectator'))).toBe(true);
    expect(projectedLookupSlots(shellModelFor(s.state, 'spectator'))).toContain('record');
  });

  it('nominate: leader instruction and waiting sentence both land', () => {
    const s = session(5);
    beginNight(s);
    completeNight(s);
    expectCell('nominate', s.state);
  });

  it('vote: voters get no sentence while voting, outsiders are told why they cannot vote', () => {
    const s = session(5);
    beginNight(s);
    completeNight(s);
    if (s.state.phase.kind !== 'nominate') throw new Error('expected nominate');
    const required = s.state.phase.requiredSize;
    const team: number[] = [s.state.leaderSeat];
    for (let seat = 0; team.length < required; seat += 1) {
      if (!team.includes(seat)) team.push(seat);
    }
    proposeTeam(s, team);
    expectCell('vote', s.state);
    // The cast count lives in the summary bar's progress; the sentence is per viewer.
    s.send(
      { actionId: avalonActionId(s.state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(2),
    );
    expect(bottomMessage(s.state, 'seated')).toBeNull();
    expect(bottomMessage(s.state, 'spectator')).toBe('你不在座位上，无法投票。');
  });

  it('keeps the preselect and vote entries pressable while a room command runs: they only open a dialog', () => {
    const flight = { inFlight: true, pendingKey: 'other-command' };
    const s = session(5);
    beginNight(s);
    completeNight(s);
    if (s.state.phase.kind !== 'nominate') throw new Error('expected nominate');
    const leader = s.state.leaderSeat;
    const preselect = shellModelFor(s.state, 'seated', leader).playerActions.actions.find(
      (action) => action.key === 'preselectTeam',
    );
    expect(roomKeyState(preselect, flight)?.kind).toBe('ready');
    const required = s.state.phase.requiredSize;
    const team: number[] = [leader];
    for (let seat = 0; team.length < required; seat += 1) {
      if (!team.includes(seat)) team.push(seat);
    }
    proposeTeam(s, team);
    const openVote = shellModelFor(s.state, 'seated').playerActions.actions.find(
      (action) => action.key === 'openVote',
    );
    expect(roomKeyState(openVote, flight)?.kind).toBe('ready');
  });

  it('quest: members get no sentence while playing, non-members wait for the team', () => {
    const s = session(5);
    beginNight(s);
    completeNight(s);
    // Team of seats 0 and 2 so both probed seated viewers are members.
    proposeTeam(s, [0, 2]);
    approveTeam(s);
    expectCell('quest', s.state);
    // The played count lives in the summary bar's progress; non-members are told to wait.
    expect(bottomMessage(s.state, 'seated')).toBeNull();
    expect(bottomMessage(s.state, 'seated', 3)).toBe('等待队员出牌…');
  });

  it('lady: holder, target and bystanders all read the public progress', () => {
    const s = session(9);
    beginNight(s);
    completeNight(s);
    playQuestRound(s);
    playQuestRound(s);
    expect(s.state.phase.kind).toBe('lady');
    expectCell('lady', s.state);
  });

  it('assassin and ended: the endgame sentences land per viewer', () => {
    const s = session(5);
    beginNight(s);
    completeNight(s);
    playQuestRound(s);
    playQuestRound(s);
    playQuestRound(s);
    expect(s.state.phase.kind).toBe('assassin');
    expectCell('assassin', s.state);
    const assassinSeat = Number(
      Object.entries(s.state.roles).find(([, roleId]) => roleId === 'assassin')?.[0],
    );
    // The accusation target must come from the dealt roles: dealing is truly
    // random, so a hardcoded seat can be the assassin's own seat, which the
    // engine rightly rejects as a self-accusation.
    const merlinSeat = Number(
      Object.entries(s.state.roles).find(([, roleId]) => roleId === 'merlin')?.[0],
    );
    s.send(
      { actionId: avalonActionId(s.state), type: 'avalon.assassin.accuse', seat: merlinSeat },
      seatUser(assassinSeat),
    );
    expect(s.state.phase.kind).toBe('ended');
    expectCell('ended', s.state);
  });
});

describe('viewing phase host line', () => {
  it('waits only after the host views and until everyone has viewed', () => {
    const s = session(5);
    startViewing(s);
    expect(bottomMessage(s.state, 'host')).toBeNull();
    s.send({ type: 'avalon.role.viewed', gameSequence: s.state.gameSequence }, seatUser(0));
    expect(bottomMessage(s.state, 'host')).toBe('还差 4 人查看');
    for (let seat = 1; seat < 5; seat += 1) {
      s.send({ type: 'avalon.role.viewed', gameSequence: s.state.gameSequence }, seatUser(seat));
    }
    expect(bottomMessage(s.state, 'host')).toBe('全员已查看');
    expect(bottomMessage(s.state, 'seated')).toBe('等待房主开始');
  });

  /** The host line, begin key and bot mark the host sees right now. */
  const progressPoint = (s: Session) => {
    const { actions } = createAvalonHostManagement({
      state: projectAvalonStateForUser(s.state, 'host'),
      capabilities: capabilities(),
      controlledSeat: null,
      releaseBot: vi.fn(),
      onMusicSettings: vi.fn(),
      submit: vi.fn(async () => true),
    });
    const begin = actions.find((action) => action.key === HOST_ACTION_KEYS.startGame);
    if (begin === undefined) throw new Error('Missing begin action');
    const botMark = actions.find((action) => action.key === HOST_ACTION_KEYS.markBotsViewed);
    return { hostLine: bottomMessage(s.state, 'host'), begin, botMark };
  };

  it('waits on every person until the last one views, naming what the begin key counts', () => {
    // All five seats are people: the walk passes 4/5, one seat short, before the gate opens.
    const s = session(5);
    startViewing(s);
    const points = [0, 1, 2, 3, 4].map((seat) => {
      s.send({ type: 'avalon.role.viewed', gameSequence: s.state.gameSequence }, seatUser(seat));
      return progressPoint(s);
    });
    const viewedNoun = expectHostLineFollowsBeginKey(points, { botMark: 'none' });
    expect(points.at(-1)?.begin.confirmation?.body).toMatch(
      new RegExp(`^全员已查看${viewedNoun}，`),
    );
  });

  it('waits on every seat exactly while the begin key is blocked, naming what it counts', () => {
    // Seats 3–4 are bots: the people view one by one, then the host marks the bots.
    const s = session(5, 3);
    startViewing(s);
    const points = [0, 1, 2].map((seat) => {
      s.send({ type: 'avalon.role.viewed', gameSequence: s.state.gameSequence }, seatUser(seat));
      return progressPoint(s);
    });
    s.send({ type: 'avalon.bots.markAllBotsViewed', gameSequence: 1 });
    points.push(progressPoint(s));
    const viewedNoun = expectHostLineFollowsBeginKey(points, { botMark: 'shown' });
    expect(points.at(-1)?.begin.confirmation?.body).toMatch(
      new RegExp(`^全员已查看${viewedNoun}，`),
    );
  });
});
