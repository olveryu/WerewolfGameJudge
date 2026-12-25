/**
 * createAvalonSeatDataSource badges: the quest phase no longer marks played
 * seats — the seat board keeps only 队员, and who has not played lives in
 * the history-summary bar, the bottom message and the quest modal. States
 * come from the real engine.
 */

import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import { getAvalonRoleDisplayName } from '@game-judge/game-engine/games/avalon/public';
import {
  type AvalonCommand,
  avalonEngine,
  type AvalonPhaseKind,
  type AvalonPlayerCount,
  type AvalonPublicCommand,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  getAvalonViewModel,
  hasViewedNightStep,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';

import { avalonCurrentNightStep, avalonViewNightCommand } from '@/test-utils/avalonState';

import {
  type AvalonSeatSourceInput,
  createAvalonSeatDataSource as createSeatSource,
} from '../avalonRoomAdapter';

function createAvalonSeatDataSource(
  input: Omit<AvalonSeatSourceInput, 'state'> & { state: AvalonState },
) {
  return createSeatSource({
    ...input,
    state: projectAvalonStateForUser(input.state, input.userId),
  });
}

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

function assignedBotState(): AvalonState {
  let commandNumber = 0;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, userId = 'host') => {
    const commandId = `bot-identity:${commandNumber++}`;
    const decision = avalonEngine.decide(state, command, {
      actor: { kind: 'user', userId },
      controlledSeat: null,
      nowMs: 1000,
      commandId,
      randomSeed: commandId,
    });
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
  };
  for (let seat = 0; seat < 4; seat += 1) {
    send(
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      seat === 0 ? 'host' : `u${seat}`,
    );
  }
  send({ type: 'room.seat.fillBots' });
  send({ type: 'avalon.roles.assign', gameSequence: 0 });
  return state;
}

function questPhaseSession() {
  let commandNumber = 0;
  let nowMs = 1000;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (
    command: AvalonPublicCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId },
      controlledSeat,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = decision.events.reduce(avalonEngine.evolve, state);
    return state;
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
    return state;
  };
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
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
  const leader = state.leaderSeat;
  send(
    {
      actionId: avalonActionId(state),
      type: 'avalon.team.preselect',
      seats: [leader, (leader + 1) % 5],
    },
    seatUser(leader),
  );
  send(
    {
      actionId: avalonActionId(state),
      type: 'avalon.team.propose',
      seats: [leader, (leader + 1) % 5],
    },
    seatUser(leader),
  );
  for (let seat = 0; seat < 5; seat += 1) {
    send(
      { actionId: avalonActionId(state), type: 'avalon.team.vote', vote: 'approve' },
      seatUser(seat),
    );
  }
  // 全员投完后倒计时到期结算（手动结束、公开 expire 均已删）：把时钟推到 deadline，以系统身份发内部结算。
  const armedVote = state.phase;
  if (armedVote.kind !== 'vote' || armedVote.deadlineAt === null) {
    throw new Error('expected an armed vote countdown');
  }
  nowMs = armedVote.deadlineAt;
  sendSystem({ type: 'avalon.phase.settleExpired' });
  const result = state.phase;
  if (result.kind !== 'voteResult' || result.deadlineAt === null)
    throw new Error('expected result');
  nowMs = result.deadlineAt;
  sendSystem({ type: 'avalon.phase.settleExpired' });
  if (state.phase.kind !== 'quest') throw new Error('expected quest phase');
  return {
    get state() {
      return state;
    },
    send,
    seatUser,
    leader,
  };
}

it('shows bot identities to the room host only', () => {
  const state = assignedBotState();
  const botSeat = 4;
  const botRole = state.roles[botSeat];
  if (botRole === undefined) throw new Error('Missing assigned bot role');

  const host = createAvalonSeatDataSource({
    state,
    revision: 1,
    userId: 'host',
    controlledSeat: null,
  });
  const player = createAvalonSeatDataSource({
    state,
    revision: 1,
    userId: 'u1',
    controlledSeat: null,
  });
  const spectator = createAvalonSeatDataSource({
    state,
    revision: 1,
    userId: 'spectator',
    controlledSeat: null,
  });

  expect(host.getSeat(botSeat).secondaryLabel).toBe(getAvalonRoleDisplayName(botRole));
  expect(host.getSeat(0).secondaryLabel).toBeNull();
  expect(player.getSeat(botSeat).secondaryLabel).toBeNull();
  expect(spectator.getSeat(botSeat).secondaryLabel).toBeNull();
});

describe('createAvalonSeatDataSource — quest played badge removed', () => {
  it('keeps only 队员 on the seat board after a team seat plays, with no 已出牌 mark', () => {
    const session = questPhaseSession();
    const leader = session.leader;
    // 出牌前：组队者本人在队伍里，组队者与队员两个事实同显。
    const beforePlay = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    expect(beforePlay.getSeat(leader)).toMatchObject({
      statusBadge: null,
      indicators: {
        selection: { kind: 'selected', label: '队员' },
        markers: [
          {
            key: 'leader',
            label: '组队者',
            tone: 'lead',
          },
        ],
        progressLabel: null,
      },
    });
    session.send(
      { actionId: avalonActionId(session.state), type: 'avalon.quest.play', play: 'success' },
      session.seatUser(leader),
    );
    const source = createAvalonSeatDataSource({
      state: session.state,
      revision: 2,
      userId: 'host',
      controlledSeat: null,
    });
    expect(source.getSeat(leader).indicators).toEqual({
      selection: { kind: 'selected', label: '队员' },
      markers: [
        {
          key: 'leader',
          label: '组队者',
          tone: 'lead',
        },
      ],
      progressLabel: null,
    });
    const other = (leader + 1) % 5;
    expect(source.getSeat(other).indicators).toEqual({
      markers: [],
      selection: { kind: 'selected', label: '队员' },
      progressLabel: null,
    });
    const outsider = (leader + 2) % 5;
    expect(source.getSeat(outsider).indicators).toEqual({
      markers: [],
      selection: null,
      progressLabel: null,
    });
  });
});

describe('createAvalonSeatDataSource — night badges', () => {
  function nightSession(humans = 5) {
    let commandNumber = 0;
    let state: AvalonState = avalonEngine.createInitialState(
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
      return state;
    };
    const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
    for (let seat = 0; seat < humans; seat += 1) {
      send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
    }
    if (humans < 5) send({ type: 'room.seat.fillBots' });
    send({ type: 'avalon.roles.assign', gameSequence: 0 });
    for (let seat = 0; seat < humans; seat += 1) {
      send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(seat));
    }
    if (humans < 5) send({ type: 'avalon.bots.markAllBotsViewed', gameSequence: 1 });
    send({ type: 'avalon.game.begin', gameSequence: 1 });
    if (state.isAudioPlaying)
      send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId }, 'host');
    if (state.phase.kind !== 'night') throw new Error('expected night phase');
    return {
      get state() {
        return state;
      },
      send,
      seatUser,
    };
  }

  function advanceNightToStep(
    session: ReturnType<typeof nightSession>,
    targetStep: 'merlinReveal' | 'percivalReveal',
  ) {
    const precedingSteps =
      targetStep === 'merlinReveal'
        ? (['evilReveal'] as const)
        : (['evilReveal', 'merlinReveal'] as const);
    for (const step of precedingSteps) {
      if (avalonCurrentNightStep(session.state) !== step) {
        throw new Error(`expected ${step} night step`);
      }
      const participants = getAvalonNightParticipants(session.state.roles, step);
      for (const seat of participants) {
        if (!hasViewedNightStep(session.state, step, seat)) {
          session.send(avalonViewNightCommand(session.state), session.seatUser(seat));
        }
      }
      if (session.state.isAudioPlaying) {
        session.send(
          { type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId },
          'host',
        );
      }
    }
    if (avalonCurrentNightStep(session.state) !== targetStep) {
      throw new Error(`expected ${targetStep} night step`);
    }
  }

  function seatWithRole(state: AvalonState, role: 'merlin' | 'percival'): number {
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      if (state.roles[seat] === role) return seat;
    }
    throw new Error(`expected a ${role} seat`);
  }

  function nightRevealHighlight(
    session: ReturnType<typeof nightSession>,
    viewerSeat: number,
    targetSeat: number,
  ) {
    const source = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: session.seatUser(viewerSeat),
      controlledSeat: null,
    });
    const target = source.getSeat(targetSeat);
    if (session.state.phase.kind === 'night') {
      expect(target.indicators?.markers).toEqual([]);
    }
    return target.highlight;
  }

  it('shows the viewed-role badge per seat during the viewing stage only', () => {
    // Viewing stage: only the seats that viewed light up.
    let commandNumber = 0;
    let state: AvalonState = avalonEngine.createInitialState(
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
      return state;
    };
    const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
    for (let seat = 0; seat < 5; seat += 1) {
      send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
    }
    send({ type: 'avalon.roles.assign', gameSequence: 0 });
    send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, seatUser(2));
    const viewingSource = createAvalonSeatDataSource({
      state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    expect(viewingSource.getSeat(2).showReadyBadge).toBe(true);
    expect(viewingSource.getSeat(1).showReadyBadge).toBe(false);

    // Night: the game has begun, so the viewing-stage badges are all cleared
    // even though every seat has a viewing record.
    const night = nightSession();
    const nightSource = createAvalonSeatDataSource({
      state: night.state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    for (let seat = 0; seat < 5; seat += 1) {
      expect(nightSource.getSeat(seat).showReadyBadge).toBe(false);
    }
  });

  it('shows 已确认 only to fellow participants of the current night step', () => {
    const session = nightSession();
    const evilSeats = getAvalonNightParticipants(session.state.roles, 'evilReveal');
    expect(evilSeats.length).toBeGreaterThanOrEqual(2);
    const firstEvil = evilSeats[0];
    const secondEvil = evilSeats[1];
    if (firstEvil === undefined || secondEvil === undefined) {
      throw new Error('expected two evil seats');
    }
    session.send(avalonViewNightCommand(session.state), session.seatUser(firstEvil));

    // A fellow evil participant sees the confirmed badge on the confirmer.
    const evilView = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: session.seatUser(secondEvil),
      controlledSeat: null,
    });
    expect(evilView.getSeat(firstEvil).indicators?.progressLabel).toBe('已确认');
    // A non-participant (good player) sees nothing about the private confirm.
    const goodSeat = [0, 1, 2, 3, 4].find((seat) => !evilSeats.includes(seat));
    if (goodSeat === undefined) throw new Error('expected a good seat');
    const goodView = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: session.seatUser(goodSeat),
      controlledSeat: null,
    });
    expect(goodView.getSeat(firstEvil).indicators?.progressLabel).toBeNull();
  });

  it('highlights evil peers only for unconfirmed evil viewers and clears them after the reveal step', () => {
    const session = nightSession();
    const evilSeats = getAvalonNightParticipants(session.state.roles, 'evilReveal');
    const viewerSeat = evilSeats[0];
    const targetSeat = evilSeats[1];
    if (viewerSeat === undefined || targetSeat === undefined) {
      throw new Error('expected two evil seats');
    }
    expect(nightRevealHighlight(session, viewerSeat, targetSeat)).toBe('danger');
    expect(nightRevealHighlight(session, viewerSeat, viewerSeat)).toBe('none');
    session.send(avalonViewNightCommand(session.state), session.seatUser(viewerSeat));
    expect(nightRevealHighlight(session, viewerSeat, targetSeat)).toBe('none');
    expect(nightRevealHighlight(session, targetSeat, viewerSeat)).toBe('danger');

    const goodSeat = [0, 1, 2, 3, 4].find((seat) => !evilSeats.includes(seat));
    if (goodSeat === undefined) throw new Error('expected a good seat');
    expect(nightRevealHighlight(session, goodSeat, targetSeat)).toBe('none');
    const spectatorSource = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: 'spectator',
      controlledSeat: null,
    });
    expect(spectatorSource.getSeat(targetSeat).highlight).toBe('none');

    advanceNightToStep(session, 'merlinReveal');
    expect(nightRevealHighlight(session, targetSeat, viewerSeat)).toBe('none');
  });

  it('uses the controlled seat’s night view while keeping its controlled highlight', () => {
    const session = nightSession(1);
    // Participants are in seat order. Only seat zero is human.
    const [peerSeat, controlledSeat] = getAvalonNightParticipants(
      session.state.roles,
      'evilReveal',
    );
    if (controlledSeat === undefined || peerSeat === undefined) {
      throw new Error('expected two evil seats');
    }
    const source = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: 'host',
      controlledSeat,
    });
    expect(source.getSeat(controlledSeat).highlight).toBe('controlled');
    expect(source.getSeat(peerSeat).highlight).toBe('danger');
    expect(source.getSeat(peerSeat).indicators?.markers).toEqual([]);
  });

  it('highlights Merlin’s revealed evil seats only for Merlin', () => {
    const session = nightSession();
    advanceNightToStep(session, 'merlinReveal');
    const merlinSeat = seatWithRole(session.state, 'merlin');
    const merlinView = getAvalonViewModel(session.state, merlinSeat);
    if (merlinView.merlinSees === null) throw new Error('expected Merlin’s night view');

    for (const evilSeat of merlinView.merlinSees) {
      expect(nightRevealHighlight(session, merlinSeat, evilSeat)).toBe('danger');
    }

    const otherSeat = [0, 1, 2, 3, 4].find((seat) => seat !== merlinSeat);
    if (otherSeat === undefined) throw new Error('expected another seat');
    expect(nightRevealHighlight(session, otherSeat, merlinView.merlinSees[0]!)).toBe('none');
  });

  it('highlights both Percival candidates identically, only for Percival until confirmation', () => {
    const session = nightSession();
    advanceNightToStep(session, 'percivalReveal');
    const percivalSeat = seatWithRole(session.state, 'percival');
    const percivalView = getAvalonViewModel(session.state, percivalSeat);
    if (percivalView.percivalSees === null) throw new Error('expected Percival’s night view');

    expect(percivalView.percivalSees).toHaveLength(2);
    for (const candidateSeat of percivalView.percivalSees) {
      expect(nightRevealHighlight(session, percivalSeat, candidateSeat)).toBe('info');
    }

    const otherSeat = [0, 1, 2, 3, 4].find((seat) => seat !== percivalSeat);
    if (otherSeat === undefined) throw new Error('expected another seat');
    expect(nightRevealHighlight(session, otherSeat, percivalView.percivalSees[0]!)).toBe('none');

    session.send(avalonViewNightCommand(session.state), session.seatUser(percivalSeat));
    for (const candidateSeat of percivalView.percivalSees) {
      expect(nightRevealHighlight(session, percivalSeat, candidateSeat)).toBe('none');
    }
  });
});

describe('createAvalonSeatDataSource — night badge window closes', () => {
  it('drops the viewed badge once the night ends', () => {
    const session = questPhaseSession();
    const source = createAvalonSeatDataSource({
      state: session.state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    for (let seat = 0; seat < 5; seat += 1) {
      expect(source.getSeat(seat).showReadyBadge).toBe(false);
    }
  });
});

describe('createAvalonSeatDataSource — nominate picked badge', () => {
  it('keeps selection independent of the leader and distinguishes replaced preselected seats', () => {
    let commandNumber = 0;
    let state: AvalonState = avalonEngine.createInitialState(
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
      return state;
    };
    const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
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
    const leader = state.leaderSeat;
    const pickedSeat = (leader + 1) % 5;
    const unpickedSeat = (leader + 2) % 5;
    // 选人在组队者的弹窗里，不是房间状态：预选前座位盘没有任何选择徽标。
    const before = createAvalonSeatDataSource({
      state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    expect(before.getSeat(pickedSeat).indicators?.selection).toBeNull();
    expect(before.getSeat(leader).indicators).toMatchObject({
      selection: null,
      markers: [{ key: 'leader' }],
    });
    // 预选锁定后全房看到「预选」；组队者徽标与选择独立。
    send(
      {
        actionId: avalonActionId(state),
        type: 'avalon.team.preselect',
        seats: [pickedSeat, leader],
      },
      seatUser(leader),
    );
    const preselected = createAvalonSeatDataSource({
      state,
      revision: 2,
      userId: 'host',
      controlledSeat: null,
    });
    expect(preselected.getSeat(pickedSeat).indicators?.selection?.kind).toBe('preselected');
    expect(preselected.getSeat(leader).indicators).toMatchObject({
      selection: { kind: 'preselected' },
      markers: [{ key: 'leader' }],
    });
    expect(preselected.getSeat(unpickedSeat).indicators?.selection).toBeNull();
    // 最终队伍与预选不同：进入投票后只有最终队伍亮「队员」，预选不再显示。
    send(
      {
        actionId: avalonActionId(state),
        type: 'avalon.team.propose',
        seats: [unpickedSeat, leader],
      },
      seatUser(leader),
    );
    const afterPropose: AvalonState = state;
    if (afterPropose.phase.kind !== 'vote') throw new Error('expected vote phase');
    const proposed = createAvalonSeatDataSource({
      state,
      revision: 3,
      userId: 'host',
      controlledSeat: null,
    });
    expect(proposed.getSeat(pickedSeat).indicators?.selection).toBeNull();
    expect(proposed.getSeat(unpickedSeat).indicators?.selection?.kind).toBe('selected');
    expect(proposed.getSeat(leader).indicators).toMatchObject({
      selection: { kind: 'selected' },
      markers: [{ key: 'leader' }],
    });
  });
});

describe('createAvalonSeatDataSource — leader badge phase gate', () => {
  function startSession(numberOfPlayers: AvalonPlayerCount) {
    let commandNumber = 0;
    let nowMs = 1000;
    let state: AvalonState = avalonEngine.createInitialState(
      { ...DEFAULT_AVALON_CONFIG, numberOfPlayers },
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
      return state;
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
      return state;
    };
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
    const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
    for (let seat = 0; seat < numberOfPlayers; seat += 1) {
      send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
    }
    return {
      get state() {
        return state;
      },
      send,
      settle,
      seatUser,
    };
  }

  type Session = ReturnType<typeof startSession>;

  /** The 组队者-carrying badge label anywhere on the seat board, or null when gated off. */
  function leaderBadgeLabel(state: AvalonState): string | null {
    const source = createAvalonSeatDataSource({
      state,
      revision: 1,
      userId: 'host',
      controlledSeat: null,
    });
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      const marker = source
        .getSeat(seat)
        .indicators?.markers.find((entry) => entry.key === 'leader');
      if (marker !== undefined) return marker.label;
    }
    return null;
  }

  function beginGame(session: Session) {
    session.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    for (let seat = 0; seat < session.state.config.numberOfPlayers; seat += 1) {
      session.send(
        { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
        session.seatUser(seat),
      );
    }
    session.send({ type: 'avalon.game.begin', gameSequence: 1 });
    if (session.state.isAudioPlaying)
      session.send({ type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId }, 'host');
  }

  function walkNightSteps(session: Session) {
    for (const step of ['evilReveal', 'merlinReveal', 'percivalReveal'] as const) {
      if (session.state.phase.kind !== 'night') break;
      for (const seat of getAvalonNightParticipants(session.state.roles, step)) {
        session.send(avalonViewNightCommand(session.state), session.seatUser(seat));
      }
      if (session.state.isAudioPlaying)
        session.send(
          { type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId },
          'host',
        );
    }
  }

  /** Proposes leader + lowest seats up to requiredSize; returns the team. */
  function proposeTeam(session: Session): number[] {
    const state = session.state;
    if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
    const team: number[] = [state.leaderSeat];
    for (let seat = 0; team.length < state.phase.requiredSize; seat += 1) {
      if (!team.includes(seat)) team.push(seat);
    }
    session.send(
      { actionId: avalonActionId(session.state), type: 'avalon.team.preselect', seats: team },
      session.seatUser(state.leaderSeat),
    );
    session.send(
      { actionId: avalonActionId(session.state), type: 'avalon.team.propose', seats: team },
      session.seatUser(state.leaderSeat),
    );
    return team;
  }

  /** Plays one full successful round starting from the nominate phase. */
  function playSuccessfulRound(session: Session) {
    const team = proposeTeam(session);
    for (let seat = 0; seat < session.state.config.numberOfPlayers; seat += 1) {
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.team.vote', vote: 'approve' },
        session.seatUser(seat),
      );
    }
    session.settle();
    for (const seat of team) {
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.quest.play', play: 'success' },
        session.seatUser(seat),
      );
    }
    session.settle();
  }

  it('shows the leader badge in daytime phases only across a game walk', () => {
    const session = startSession(5);
    const seen: Array<readonly [AvalonPhaseKind, string | null]> = [];
    const record = () => {
      seen.push([session.state.phase.kind, leaderBadgeLabel(session.state)] as const);
    };
    record();
    session.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    record();
    for (let seat = 0; seat < 5; seat += 1) {
      session.send(
        { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
        session.seatUser(seat),
      );
    }
    session.send({ type: 'avalon.game.begin', gameSequence: 1 });
    if (session.state.isAudioPlaying)
      session.send({ type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId }, 'host');
    record();
    walkNightSteps(session);
    record();
    const team = proposeTeam(session);
    record();
    for (let seat = 0; seat < 5; seat += 1) {
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.team.vote', vote: 'approve' },
        session.seatUser(seat),
      );
    }
    session.settle();
    record();
    for (const seat of team) {
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.quest.play', play: 'success' },
        session.seatUser(seat),
      );
    }
    session.settle();
    record();
    expect(seen).toEqual([
      ['lobby', null],
      ['viewing', null],
      ['night', null],
      ['nominate', '组队者'],
      ['vote', '组队者'],
      ['quest', '组队者'],
      ['nominate', '组队者'],
    ]);
  });

  it.each([9, 10] as const)(
    'shows the Lady from the first day phase and transfers it independently in a %i-player game',
    (numberOfPlayers) => {
      const session = startSession(numberOfPlayers);
      const source = () =>
        createAvalonSeatDataSource({
          state: session.state,
          revision: 1,
          userId: 'host',
          controlledSeat: null,
        });
      const ladySeats = () => {
        const seats = source();
        return Array.from({ length: numberOfPlayers }, (_entry, seat) => seat).filter((seat) =>
          seats.getSeat(seat).indicators?.markers.some((marker) => marker.key === 'lady'),
        );
      };
      expect(ladySeats()).toEqual([]);
      session.send({ type: 'avalon.roles.assign', gameSequence: 0 });
      const holder = session.state.ladyHolderSeat;
      if (holder === null) throw new Error('expected initial Lady holder');
      expect(session.state.phase.kind).toBe('viewing');
      expect(ladySeats()).toEqual([]);
      for (let seat = 0; seat < numberOfPlayers; seat += 1) {
        session.send(
          { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
          session.seatUser(seat),
        );
      }
      session.send({ type: 'avalon.game.begin', gameSequence: 1 });
      if (session.state.isAudioPlaying)
        session.send({ type: 'avalon.audio.ack', audioBatchId: session.state.audioBatchId });
      expect(session.state.phase.kind).toBe('night');
      expect(ladySeats()).toEqual([]);
      walkNightSteps(session);
      expect(session.state.phase.kind).toBe('nominate');
      expect(ladySeats()).toEqual([holder]);
      playSuccessfulRound(session);
      playSuccessfulRound(session);
      if (session.state.phase.kind !== 'lady') throw new Error('expected lady phase');
      expect(leaderBadgeLabel(session.state)).toBe('组队者');
      const target = (session.state.leaderSeat + 1) % numberOfPlayers;
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.lady.check', seat: target },
        session.seatUser(holder),
      );
      expect(ladySeats()).toEqual([holder]);
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.lady.acknowledge' },
        session.seatUser(holder),
      );
      expect(ladySeats()).toEqual([target]);
      proposeTeam(session);
      expect(source().getSeat(target).indicators).toMatchObject({
        selection: { kind: 'selected', label: '队员' },
        markers: [{ key: 'leader' }, { key: 'lady' }],
        progressLabel: null,
      });
      session.send(
        { actionId: avalonActionId(session.state), type: 'avalon.team.vote', vote: 'approve' },
        session.seatUser(target),
      );
      expect(source().getSeat(target).indicators?.progressLabel).toBeNull();
      expect(source().getSeat(target).indicators?.selection).toEqual({
        kind: 'selected',
        label: '队员',
      });
    },
  );

  it('shows the leader badge in the assassin phase and drops it once ended', () => {
    const session = startSession(5);
    beginGame(session);
    walkNightSteps(session);
    playSuccessfulRound(session);
    playSuccessfulRound(session);
    playSuccessfulRound(session);
    if (session.state.phase.kind !== 'assassin') throw new Error('expected assassin phase');
    expect(leaderBadgeLabel(session.state)).toBe('组队者');
    const assassinKey = Object.keys(session.state.roles).find(
      (key) => session.state.roles[Number(key)] === 'assassin',
    );
    if (assassinKey === undefined) throw new Error('expected an assassin');
    const assassinSeat = Number(assassinKey);
    session.send(
      {
        actionId: avalonActionId(session.state),
        type: 'avalon.assassin.accuse',
        seat: (assassinSeat + 1) % 5,
      },
      session.seatUser(assassinSeat),
    );
    const endedState = session.state;
    if (endedState.phase.kind !== 'ended') throw new Error('expected ended phase');
    expect(leaderBadgeLabel(endedState)).toBeNull();
  });
});
