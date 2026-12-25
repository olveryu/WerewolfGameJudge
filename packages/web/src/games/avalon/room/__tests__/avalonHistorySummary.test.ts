/**
 * createAvalonHistorySummary: the bottom summary is a pure
 * projection of authoritative state — latest settle conclusion first,
 * current-round status otherwise, absent in lobby, viewing and night.
 * Driven through real engine commands, never injected state.
 */
import { avalonActionId } from '@game-judge/game-engine/games/avalon/public';
import {
  type AvalonCommand,
  avalonEngine,
  type AvalonState,
  DEFAULT_AVALON_CONFIG,
  getAvalonNightParticipants,
  isAvalonEvilRole,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';

import { avalonViewNightCommand } from '@/test-utils/avalonState';

import { createAvalonHistorySummary as summarize } from '../avalonRoomAdapter';

function createAvalonHistorySummary(state: AvalonState) {
  return summarize(projectAvalonStateForUser(state, 'spectator'));
}

type CommandContext = Parameters<typeof avalonEngine.decide>[2];

function session() {
  let commandNumber = 0;
  let nowMs = 1000;
  let state: AvalonState = avalonEngine.createInitialState(
    { ...DEFAULT_AVALON_CONFIG, numberOfPlayers: 5 },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  const send = (command: AvalonCommand, userId = 'host') => {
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
  const userOf = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  for (let seat = 0; seat < 5; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, userOf(seat));
  }
  const ackAudio = () => {
    if (state.isAudioPlaying) send({ type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
  };
  /** 全员投完/出完后把时钟推到 deadline，以系统身份发内部结算——唯一关轮路径（手动结算、公开 expire 均已删）。 */
  const settlePhase = () => {
    const phase = state.phase;
    if (
      (phase.kind !== 'vote' &&
        phase.kind !== 'quest' &&
        phase.kind !== 'voteResult' &&
        phase.kind !== 'questResult') ||
      phase.deadlineAt === null
    ) {
      throw new Error('expected an armed vote or quest countdown');
    }
    nowMs = phase.deadlineAt;
    sendSystem({ type: 'avalon.phase.settleExpired' });
  };
  return {
    get state() {
      return state;
    },
    send,
    userOf,
    /** Deals, clears the viewing checkpoint, and passes the first night. */
    toNominate() {
      send({ type: 'avalon.roles.assign', gameSequence: 0 });
      for (let seat = 0; seat < 5; seat += 1)
        send({ type: 'avalon.role.viewed', gameSequence: state.gameSequence }, userOf(seat));
      send({ type: 'avalon.game.begin', gameSequence: 1 });
      ackAudio();
      while (state.phase.kind === 'night') {
        const participants = getAvalonNightParticipants(
          state.roles,
          state.phase.steps.current!.stepId,
        );
        for (const seat of participants) send(avalonViewNightCommand(state), userOf(seat));
        ackAudio();
      }
      if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
    },
    /** Proposes the leader's team and settles the vote with one ballot for all. */
    settleVote(ballot: 'approve' | 'reject') {
      if (state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
      const leader = state.leaderSeat;
      const size = state.phase.requiredSize;
      const team = Array.from({ length: size }, (_, index) => (leader + index) % 5);
      send(
        { actionId: avalonActionId(state), type: 'avalon.team.preselect', seats: team },
        userOf(leader),
      );
      send(
        { actionId: avalonActionId(state), type: 'avalon.team.propose', seats: team },
        userOf(leader),
      );
      for (let seat = 0; seat < 5; seat += 1) {
        send(
          { actionId: avalonActionId(state), type: 'avalon.team.vote', vote: ballot },
          userOf(seat),
        );
      }
      settlePhase();
      settlePhase();
      return team;
    },
    /** Settles the in-flight quest; the first evil team member (if any) fails it. */
    settleQuest() {
      if (state.phase.kind !== 'quest') throw new Error('expected quest phase');
      for (const seat of state.phase.teamSeats) {
        const play = isAvalonEvilRole(state.roles[seat]!) ? 'fail' : 'success';
        send({ actionId: avalonActionId(state), type: 'avalon.quest.play', play }, userOf(seat));
      }
      settlePhase();
    },
  };
}

describe('createAvalonHistorySummary', () => {
  it('is hidden in the lobby, identity viewing and night', () => {
    const room = session();
    expect(createAvalonHistorySummary(room.state)).toBeNull();
    room.send({ type: 'avalon.roles.assign', gameSequence: 0 });
    expect(createAvalonHistorySummary(room.state)).toBeNull();
    for (let seat = 0; seat < 5; seat += 1) {
      room.send(
        { type: 'avalon.role.viewed', gameSequence: room.state.gameSequence },
        room.userOf(seat),
      );
    }
    room.send({ type: 'avalon.game.begin', gameSequence: 1 });
    expect(createAvalonHistorySummary(room.state)).toBeNull();
  });

  it('narrates the current proposal while nominating and voting', () => {
    const room = session();
    room.toNominate();
    expect(createAvalonHistorySummary(room.state)).toBe('任务一 · 第1次提案 · 组队者组队中');
    if (room.state.phase.kind !== 'nominate') throw new Error('expected nominate phase');
    const leader = room.state.leaderSeat;
    const team = [leader, (leader + 1) % 5];
    room.send(
      { actionId: avalonActionId(room.state), type: 'avalon.team.preselect', seats: team },
      room.userOf(leader),
    );
    room.send(
      { actionId: avalonActionId(room.state), type: 'avalon.team.propose', seats: team },
      room.userOf(leader),
    );
    expect(createAvalonHistorySummary(room.state)).toBe('任务一 · 第1次提案投票中');
  });

  it('shows the vote conclusion after a rejection and after an approval', () => {
    const room = session();
    room.toNominate();
    room.settleVote('reject');
    expect(createAvalonHistorySummary(room.state)).toBe('任务一 · 提案被否决（赞成 0 · 反对 5）');
    room.settleVote('approve');
    expect(room.state.phase.kind).toBe('quest');
    expect(createAvalonHistorySummary(room.state)).toBe('任务一 · 队伍通过（赞成 5 · 反对 0）');
  });

  it('shows the quest conclusion once the quest settles', () => {
    const room = session();
    room.toNominate();
    // Round 1 team is leader + next seat; whether it fails depends on the
    // dealt roles, so assert against the recorded outcome either way.
    room.settleVote('approve');
    room.settleQuest();
    const record = room.state.roundHistory[0];
    if (record?.quest === null || record?.quest === undefined)
      throw new Error('expected a settled quest record');
    const expected =
      record.quest.result === 'success'
        ? `任务一 · 成功（成功牌 ${record.quest.successCount}）`
        : `任务一 · 失败（失败牌 ${record.quest.failCount}）`;
    expect(createAvalonHistorySummary(room.state)).toBe(expected);
  });

  it('shows automatic approval without vote counts', () => {
    const room = session();
    room.toNominate();
    for (let attempt = 0; attempt < 4; attempt += 1) room.settleVote('reject');
    const leader = room.state.leaderSeat;
    const team = [leader, (leader + 1) % 5];
    room.send(
      { actionId: avalonActionId(room.state), type: 'avalon.team.preselect', seats: team },
      room.userOf(leader),
    );
    room.send(
      { actionId: avalonActionId(room.state), type: 'avalon.team.propose', seats: team },
      room.userOf(leader),
    );
    expect(room.state.phase.kind).toBe('voteResult');
    expect(createAvalonHistorySummary(room.state)).toBe('任务一 · 队伍自动通过');
  });
});
