/**
 * createAvalonHostManagement characterization (AU-31): phase × host
 * snapshots from real engine states in a bot-filled room (every bot
 * action driven by the host through controlled seats, as in play).
 */
import {
  type AvalonCommand,
  avalonEngine,
  type AvalonPublicCommand,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  isAvalonEvilRole,
  isBotSeat,
  parseAvalonState,
} from '@game-judge/game-engine/games/avalon/public';

import type { RoomCommandFlight } from '@/features/room/model/hostManagementActions';
import {
  createRoomSetupCapabilities,
  type RoomCapabilities,
} from '@/features/room/model/RoomCapabilities';
import type { RoomReviewEntry } from '@/features/room/review/roomReviewActions';
import { avalonViewNightCommand } from '@/test-utils/avalonState';
import { hostTaskBody } from '@/test-utils/hostTask';

import { createAvalonHostManagement } from '../avalonRoomAdapter';

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

const PLAYER_COUNT = 6;

function capabilities(
  isSetup: boolean,
): Pick<RoomCapabilities, 'canConfigureGame' | 'canFillBots' | 'canClearSeats' | 'canShareRoom'> {
  return createRoomSetupCapabilities({
    isSetup,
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
  });
}

const submit = vi.fn(async () => true);
const releaseBot = vi.fn();
const IDLE: RoomCommandFlight = { isSubmitting: false, pendingActionKey: null };

/** The review entry the room hook hands over: present once the game ended, null before. */
function reviewEntryFor(state: AvalonState): RoomReviewEntry | null {
  return state.phase.kind === 'ended' ? { isEnabled: true, onPress: vi.fn() } : null;
}

function build(
  state: AvalonState,
  isSetup: boolean,
  flight: RoomCommandFlight = IDLE,
  review: RoomReviewEntry | null = reviewEntryFor(state),
) {
  return createAvalonHostManagement({
    state,
    capabilities: capabilities(isSetup),
    flight,
    controlledSeat: null,
    releaseBot,
    review,
    onMusicSettings: vi.fn(),
    submit,
  });
}

function session() {
  let nowMs = 1000;
  let commandNumber = 0;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: PLAYER_COUNT },
    { roomCode: '1234', hostUserId: 'host', nowMs, commandId: 'create' },
  );
  const send = (command: AvalonPublicCommand, controlledSeat: number | null = null) => {
    const context: CommandContext = {
      actor: { kind: 'user', userId: 'host' },
      controlledSeat,
      nowMs,
      commandId: `command:${commandNumber++}`,
      randomSeed: `seed:${commandNumber}`,
    };
    const decision = avalonEngine.decide(state, command, context);
    if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
    state = parseAvalonState(
      JSON.parse(
        JSON.stringify(avalonEngine.normalize(decision.events.reduce(avalonEngine.evolve, state))),
      ),
    );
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
    state = parseAvalonState(
      JSON.parse(
        JSON.stringify(avalonEngine.normalize(decision.events.reduce(avalonEngine.evolve, state))),
      ),
    );
  };
  /** Acts for a seat the way the client does: plainly for the host seat, via takeover for bots. */
  const sendAsSeat = (command: AvalonPublicCommand, seat: number) =>
    send(command, seat === 0 ? null : seat);
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  const settle = (confirm = true) => {
    const phase = state.phase;
    if ((phase.kind !== 'vote' && phase.kind !== 'quest') || phase.deadlineAt === null) return;
    nowMs = phase.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
    if (confirm) {
      const result = state.phase;
      if (
        (result.kind !== 'voteResult' && result.kind !== 'questResult') ||
        result.deadlineAt === null
      )
        throw new Error('expected result countdown');
      nowMs = result.deadlineAt;
      sendSystem({ type: 'avalon.phase.settleExpired' });
    }
  };
  const ackAudio = () => {
    if (state.isAudioPlaying) send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
  };
  return {
    get state() {
      return state;
    },
    send,
    sendAsSeat,
    settle,
    ackAudio,
    seatHost() {
      send({ type: 'room.seat.take', seat: 0, profile: { displayName: '房主' } });
    },
    fill() {
      send({ type: 'room.seat.fillBots' });
    },
    /** Starts without marking the bots, leaving their viewed records open. */
    startWithUnmarkedBots() {
      send({ type: 'avalon.roles.assign' });
      send({ type: 'avalon.role.viewed' });
      ackAudio();
    },
    startToNominate() {
      send({ type: 'avalon.roles.assign' });
      // Only the host is human: the host views, then marks the bots,
      // then begins the game into the night.
      send({ type: 'avalon.role.viewed' });
      send({ type: 'avalon.bots.markAllBotsViewed' });
      send({ type: 'avalon.game.begin' });
      ackAudio();
      while (state.phase.kind === 'night') {
        const participants = getAvalonNightParticipants(
          state.roles,
          state.phase.steps.current!.stepId,
        );
        for (const seat of participants) sendAsSeat(avalonViewNightCommand(state), seat);
        ackAudio();
      }
    },
    passLady() {
      const phase = state.phase;
      if (phase.kind !== 'lady') return;
      const pick = Array.from({ length: PLAYER_COUNT }, (_, seat) => seat).find(
        (seat) => seat !== phase.holderSeat && !phase.examinedSeats.includes(seat),
      );
      if (pick === undefined) throw new Error('no lady target available');
      sendAsSeat({ type: 'avalon.lady.check', seat: pick }, phase.holderSeat);
      sendAsSeat({ type: 'avalon.lady.acknowledge' }, phase.holderSeat);
      ackAudio();
    },
    /** One quest round rigged to fail: an evil seat is always on the team and plays fail. */
    failQuestRound() {
      const phase = state.phase;
      if (phase.kind !== 'nominate') throw new Error(`expected nominate, got ${phase.kind}`);
      const evilSeat = Array.from({ length: PLAYER_COUNT }, (_, seat) => seat).find((seat) =>
        isAvalonEvilRole(state.roles[seat]!),
      );
      if (evilSeat === undefined) throw new Error('no evil seat dealt');
      const team = [
        evilSeat,
        ...Array.from({ length: PLAYER_COUNT }, (_, seat) => seat).filter(
          (seat) => seat !== evilSeat,
        ),
      ].slice(0, phase.requiredSize);
      sendAsSeat({ type: 'avalon.team.preselect', seats: team }, state.leaderSeat);
      sendAsSeat({ type: 'avalon.team.propose', seats: team }, state.leaderSeat);
      for (let seat = 0; seat < PLAYER_COUNT; seat += 1)
        sendAsSeat({ type: 'avalon.team.vote', vote: 'approve' }, seat);
      settle();
      const questPhase = state.phase;
      if (questPhase.kind !== 'quest') throw new Error(`expected quest, got ${questPhase.kind}`);
      for (const seat of questPhase.teamSeats)
        sendAsSeat(
          { type: 'avalon.quest.play', play: seat === evilSeat ? 'fail' : 'success' },
          seat,
        );
      if (state.phase.kind === 'quest') settle();
      ackAudio();
      this.passLady();
    },
    playToEnded() {
      for (let round = 0; round < 5 && state.phase.kind !== 'ended'; round += 1) {
        this.failQuestRound();
      }
    },
    isBotSeat(seat: number) {
      return isBotSeat(state.roster, seat);
    },
  };
}

describe('createAvalonHostManagement', () => {
  it('waits for the seated host to view their identity before marking start pending', () => {
    const game = session();
    game.seatHost();
    game.fill();
    expect(build(game.state, true).pendingActionKeys).toEqual(['assign-roles']);
    game.send({ type: 'avalon.roles.assign' });
    expect(build(game.state, false).pendingActionKeys).toEqual([]);
    game.send({ type: 'avalon.role.viewed' });
    const management = build(game.state, false);
    expect(management.pendingActionKeys).toEqual(['start-game']);
    expect(management.actions[0]?.state.kind).toBe('blocked');
  });

  it('pins the lobby panel: start reason counts the missing seats, room trio present', () => {
    const game = session();
    game.seatHost();
    const model = build(game.state, true);
    expect(model?.actions[0]).toMatchObject({
      key: 'assign-roles',
      label: '分配角色',
      testID: 'assign-roles-button',
      state: { kind: 'blocked', reason: '座位尚未坐满（还差 5 人）' },
    });
    expect(model?.actions.slice(1).map((action) => action.key)).toEqual([
      'configure-game',
      'fill-bots',
      'clear-seats',
      'music-settings',
    ]);
    game.fill();
    expect(build(game.state, true)?.actions[0]).toMatchObject({
      state: { kind: 'ready' },
    });
  });

  it('shows the full-room assign action busy while its own command is in flight', () => {
    const game = session();
    game.seatHost();
    game.fill();
    const model = build(game.state, true, { isSubmitting: true, pendingActionKey: 'assign-roles' });
    // Its own command in flight: busy, no press handler (the room IS full — the flight, not a
    // seat shortage, is what holds it); the room's other command keys are blocked meanwhile.
    expect(model.actions[0]).toMatchObject({
      key: 'assign-roles',
      label: '分配角色',
      state: { kind: 'busy' },
    });
    expect(model.actions[0]?.state).not.toHaveProperty('onPress');
    for (const key of ['fill-bots', 'clear-seats']) {
      expect(model.actions.find((action) => action.key === key)?.state).toEqual({
        kind: 'blocked',
        reason: '有操作正在提交，请稍候',
      });
    }
    // Opening the settings dialog submits nothing, so the flight does not hold it.
    expect(model.actions.find((action) => action.key === 'configure-game')?.state.kind).toBe(
      'ready',
    );
  });

  it('blocks the assign action while another room command is in flight', () => {
    const game = session();
    game.seatHost();
    game.fill();
    const model = build(game.state, true, { isSubmitting: true, pendingActionKey: 'fill-bots' });
    expect(model.actions[0]?.state).toEqual({ kind: 'blocked', reason: '有操作正在提交，请稍候' });
    expect(model.actions.find((action) => action.key === 'fill-bots')?.state.kind).toBe('busy');
  });

  it('keeps abort available during nomination without empty management sections', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    expect(game.state.phase.kind).toBe('nominate');
    const model = build(game.state, false);
    expect(model?.actions.map((action) => action.key)).toEqual(['restart']);
    expect(model?.actions[0]).toMatchObject({ key: 'restart', state: { kind: 'ready' } });
    expect(hostTaskBody(model)).toBeNull();
  });

  it('offers the bot-viewing scaffold while bot seats are unmarked, then drops it', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startWithUnmarkedBots();
    expect(game.state.phase.kind).toBe('viewing');
    const model = build(game.state, false);
    // Viewing panel: begin waits for the checkpoint (only the host has
    // viewed), the scaffold action fills the bot records.
    expect(model?.actions.map((action) => action.key)).toEqual([
      'start-game',
      'music-settings',
      'mark-bots-viewed',
      'restart',
    ]);
    expect(model?.actions[0]).toMatchObject({
      key: 'start-game',
      label: '开始游戏',
      state: { kind: 'blocked', reason: '1/6 位玩家已查看身份，等待剩余玩家' },
    });
    expect(model?.actions[2]).toMatchObject({
      label: '标记机器人已查看',
      category: 'host',
    });

    game.send({ type: 'avalon.bots.markAllBotsViewed' });
    const after = build(game.state, false);
    expect(after?.actions.map((action) => action.key)).toEqual([
      'start-game',
      'music-settings',
      'restart',
    ]);
    expect(after?.actions[0]).toMatchObject({
      key: 'start-game',
      state: { kind: 'ready' },
    });
  });

  it('keeps abort available in vote and quest without restoring manual settlement', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    const phase = game.state.phase;
    if (phase.kind !== 'nominate') throw new Error('expected nominate');
    const team = Array.from({ length: phase.requiredSize }, (_, seat) => seat);
    game.sendAsSeat({ type: 'avalon.team.preselect', seats: team }, game.state.leaderSeat);
    game.sendAsSeat({ type: 'avalon.team.propose', seats: team }, game.state.leaderSeat);
    expect(game.state.phase.kind).toBe('vote');
    const voteModel = build(game.state, false);
    expect(voteModel?.actions.map((action) => action.key)).toEqual(['restart']);
    for (let seat = 0; seat < PLAYER_COUNT; seat += 1)
      game.sendAsSeat({ type: 'avalon.team.vote', vote: 'approve' }, seat);
    game.settle();
    expect(game.state.phase.kind).toBe('quest');
    const questModel = build(game.state, false);
    expect(questModel?.actions.map((action) => action.key)).toEqual(['restart']);
  });

  describe('task body', () => {
    it('blocks role assignment in the lobby with the missing-seat count', () => {
      const game = session();
      game.seatHost();
      const primary = hostTaskBody(build(game.state, true));
      expect(primary).toMatchObject({ action: { key: 'assign-roles', label: '分配角色' } });
      if (primary?.kind !== 'action') throw new Error('expected an action task body');
      expect(primary.action.state).toEqual({
        kind: 'blocked',
        reason: '座位尚未坐满（还差 5 人）',
      });
    });

    it('offers role assignment once the room is full', () => {
      const game = session();
      game.seatHost();
      game.fill();
      const primary = hostTaskBody(build(game.state, true));
      expect(primary).toMatchObject({ action: { key: 'assign-roles', label: '分配角色' } });
      if (primary?.kind !== 'action' || primary.action.state.kind !== 'ready')
        throw new Error('expected a ready action task body');
    });

    it('blocks game start while players have not viewed, then offers it once all have', () => {
      const game = session();
      game.seatHost();
      game.fill();
      game.startWithUnmarkedBots();
      const blocked = hostTaskBody(build(game.state, false));
      expect(blocked).toMatchObject({ action: { key: 'start-game', label: '开始游戏' } });
      if (blocked?.kind !== 'action') throw new Error('expected an action task body');
      expect(blocked.action.state).toEqual({
        kind: 'blocked',
        reason: '1/6 位玩家已查看身份，等待剩余玩家',
      });

      game.send({ type: 'avalon.bots.markAllBotsViewed' });
      const ready = hostTaskBody(build(game.state, false));
      if (ready?.kind !== 'action' || ready.action.state.kind !== 'ready')
        throw new Error('expected a ready action task body');
    });

    it('has no task body in the nomination phase', () => {
      const game = session();
      game.seatHost();
      game.fill();
      game.startToNominate();
      expect(hostTaskBody(build(game.state, false))).toBeNull();
    });
  });

  it('exposes no enabled panel action while the night narration is playing', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.send({ type: 'avalon.roles.assign' });
    game.send({ type: 'avalon.role.viewed' });
    game.send({ type: 'avalon.bots.markAllBotsViewed' });
    game.send({ type: 'avalon.game.begin' });
    // No ack: the first night step's narration is still playing. The
    // factory exit runs the shared audio playback lock, so whatever
    // actions the panel carries, none of them is enabled.
    expect(game.state.phase.kind).toBe('night');
    expect(game.state.isAudioPlaying).toBe(true);
    const locked = build(game.state, false);
    expect(locked).not.toBeNull();
    for (const action of locked.actions) {
      expect(action.state.kind).toBe('blocked');
      expect(action.state).not.toHaveProperty('onPress');
    }

    game.ackAudio();
    expect(game.state.isAudioPlaying).toBe(false);
    const idle = build(game.state, false);
    expect(idle?.actions.map((action) => action.key)).toEqual(
      locked.actions.map((action) => action.key),
    );
  });

  it('declares the restart confirmation and dispatches on press', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    const action = build(game.state, false)?.actions.find((entry) => entry.key === 'restart');
    if (action?.state.kind !== 'ready') throw new Error('expected enabled restart');
    expect(action.confirmation).toMatchObject({
      title: '重新开始？',
      tone: 'danger',
      confirmLabel: '重新开始',
    });
    expect(action.confirmation?.body).toContain('不结算完成奖励');
    action.state.onPress();
    expect(submit).toHaveBeenCalledWith(
      '重新开始',
      {
        type: 'avalon.game.restart',
        gameSequence: game.state.gameSequence,
        wasEnded: false,
      },
      { actionKey: 'restart' },
    );
  });

  it('exposes bot confirmation after narration and submits the host command without takeover', () => {
    submit.mockClear();
    const game = session();
    game.fill();
    game.send({ type: 'avalon.roles.assign' });
    game.send({ type: 'avalon.bots.markAllBotsViewed' });
    game.send({ type: 'avalon.game.begin' });
    game.ackAudio();
    const action = build(game.state, false)?.actions.find(
      (entry) => entry.key === 'mark-bots-confirmed',
    );
    if (action?.state.kind !== 'ready') throw new Error('expected enabled bot confirmation');
    expect(action.confirmation).toEqual({
      title: '标记机器人已确认？',
      body: '将为本阶段的机器人确认信息。',
    });
    action.state.onPress();
    expect(submit).toHaveBeenCalledWith(
      '标记机器人已确认',
      {
        type: 'avalon.bots.markAllBotsGroupConfirmed',
      },
      { actionKey: 'mark-bots-confirmed' },
    );
  });

  it('does not offer bot confirmations at the automatic vote result', () => {
    submit.mockClear();
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    if (game.state.phase.kind !== 'nominate') throw new Error('expected nominate');
    const seats = Array.from({ length: game.state.phase.requiredSize }, (_, seat) => seat);
    game.sendAsSeat({ type: 'avalon.team.preselect', seats }, game.state.leaderSeat);
    game.sendAsSeat({ type: 'avalon.team.propose', seats }, game.state.leaderSeat);
    for (let seat = 0; seat < PLAYER_COUNT; seat += 1) {
      game.sendAsSeat({ type: 'avalon.team.vote', vote: 'approve' }, seat);
    }
    game.settle(false);
    expect(game.state.phase).toMatchObject({ kind: 'voteResult' });
    const action = build(game.state, false)?.actions.find(
      (entry) => entry.key === 'mark-bots-confirmed',
    );
    expect(action).toBeUndefined();
  });

  it('pins the terminal panel on the shared builders after three failed quests', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    game.playToEnded();
    expect(game.state.phase.kind).toBe('ended');
    const model = build(game.state, false);
    const actions = model?.actions ?? [];
    expect(actions.map((action) => action.key)).toEqual(['review', 'restart']);
    expect(model?.actions.map((action) => action.key)).not.toContain('music-settings');
    expect(actions.map((action) => action.testID)).toEqual([
      'room-review-host-action',
      'restart-button',
    ]);
    // The closing task fills the review and keeps the restart beside it as a secondary key.
    const task = hostTaskBody(model);
    if (task?.kind !== 'choice') throw new Error('expected a choice task body');
    expect(task.primary.key).toBe('review');
    expect(task.secondaries.map((action) => action.key)).toEqual(['restart']);
    const restart = actions[1];
    if (restart === undefined || restart.state.kind !== 'ready')
      throw new Error('expected enabled restart');
    expect(restart.confirmation).toEqual({
      title: '重新开始？',
      body: expect.stringContaining('本局已结算') as unknown,
      tone: 'danger',
      confirmLabel: '重新开始',
    });
  });

  it('routes the host review action through the shared review entry', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    game.playToEnded();
    expect(game.state.phase.kind).toBe('ended');
    const openReview = vi.fn();
    const model = build(game.state, false, IDLE, { isEnabled: true, onPress: openReview });
    const review = model?.actions.find((action) => action.key === 'review');
    expect(review).toMatchObject({
      label: '本局复盘',
      category: 'resource',
      state: { kind: 'ready' },
    });
    if (review?.state.kind === 'ready') review.state.onPress();
    expect(openReview).toHaveBeenCalledTimes(1);
  });

  it('fails fast when the ended panel has no review entry', () => {
    const game = session();
    game.seatHost();
    game.fill();
    game.startToNominate();
    game.playToEnded();
    expect(() => build(game.state, false, IDLE, null)).toThrow(
      '[FAIL-FAST] Avalon ended host has no review entry',
    );
  });
});
