/**
 * The Avalon engine test game: seats every player and drives the game through authoritative
 * commands (moved from engine.test.ts so the rules tests and the assistant context contract play
 * the same flows).
 */

import { expect } from 'vitest';

import { createEngineSession } from '../../../platform/engine/__tests__/engineSession';
import { isBotSeat } from '../../../platform/room/seating';
import { avalonActionId } from '../commands/actionId';
import type { AvalonCommand } from '../commands/types';
import { avalonEngine } from '../engine';
import { parseAvalonState } from '../state/parseState';
import {
  type AvalonBallot,
  type AvalonConfig,
  type AvalonPlay,
  type AvalonRoleId,
  DEFAULT_AVALON_CONFIG,
  isAvalonEvilRole,
  isAvalonGoodRole,
} from '../state/types';
import { currentNightActors, viewNight } from './avalonNightDriver';

export type AvalonTestGame = ReturnType<typeof game>;

export function game(configOverrides: Partial<AvalonConfig> = {}, humanCount?: number) {
  const numberOfPlayers = configOverrides.numberOfPlayers ?? DEFAULT_AVALON_CONFIG.numberOfPlayers;
  const session = createEngineSession(avalonEngine, {
    config: { ...DEFAULT_AVALON_CONFIG, ...configOverrides },
    parse: parseAvalonState,
  });
  const send = (command: AvalonCommand, userId = 'host', controlledSeat: number | null = null) =>
    session.send(command, userId, controlledSeat);
  const decideAs = (
    command: AvalonCommand,
    userId = 'host',
    controlledSeat: number | null = null,
  ) => session.decide(command, userId, controlledSeat);
  const seatUser = (seat: number) => (seat === 0 ? 'host' : `u${seat}`);
  /** The host ack for the batch currently queued in the session state. */
  const currentAck = (): AvalonCommand => ({
    type: 'avalon.audio.ack',
    audioBatchId: session.state.audioBatchId,
  });
  const seatCount = humanCount ?? numberOfPlayers;
  for (let seat = 0; seat < seatCount; seat += 1) {
    send({ type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } }, seatUser(seat));
  }
  const api = {
    /** The engine session itself, for harnesses that observe every committed state. */
    session,
    get state() {
      return session.state;
    },
    phase() {
      return session.state.phase;
    },
    effects: session.effects,
    send,
    decideAs,
    seatUser,
    currentAck,
    expectReject(
      command: AvalonCommand,
      reason: string,
      userId = 'host',
      controlledSeat: number | null = null,
    ) {
      const decision = decideAs(command, userId, controlledSeat);
      expect(decision.kind).toBe('reject');
      if (decision.kind === 'reject') expect(decision.reason).toBe(reason);
    },
    /** The system settle decision must reject with the given reason. */
    expectSettleReject(reason: string) {
      const decision = api.decideSystem({ type: 'avalon.phase.settleExpired' });
      expect(decision.kind).toBe('reject');
      if (decision.kind === 'reject') expect(decision.reason).toBe(reason);
    },
    seatOfRole(role: AvalonRoleId): number {
      const seat = Object.keys(session.state.roles).find(
        (key) => session.state.roles[Number(key)] === role,
      );
      if (seat === undefined) throw new Error(`role ${role} not dealt`);
      return Number(seat);
    },
    goodSeats(): number[] {
      return Object.keys(session.state.roles)
        .map(Number)
        .filter((seat) => isAvalonGoodRole(session.state.roles[seat]!));
    },
    evilSeats(): number[] {
      return Object.keys(session.state.roles)
        .map(Number)
        .filter((seat) => isAvalonEvilRole(session.state.roles[seat]!));
    },
    startGame() {
      send({ type: 'avalon.roles.assign', gameSequence: session.state.gameSequence });
      // 身份查看协议：真人各自查看角色，机器人由房主标记已查看，
      // 否则房主的开始命令不放行。按当前状态的人数扫全部座位
      // （config 中途改人数后新入座的真人也要查看）。
      for (let seat = 0; seat < session.state.config.numberOfPlayers; seat += 1) {
        if (!isBotSeat(session.state.roster, seat))
          send(
            { type: 'avalon.role.viewed', gameSequence: session.state.gameSequence },
            seatUser(seat),
          );
      }
      // 无机器人座位时标记命令会被拒（Wave 8 与狼人杀口径对齐），只在有 bot 时发；
      // 隐式补位的 bot 在 seatCount 之外，按整局人数扫。
      const hasBotSeat = Array.from(
        { length: session.state.config.numberOfPlayers },
        (_, seat) => seat,
      ).some((seat) => isBotSeat(session.state.roster, seat));
      if (hasBotSeat)
        send(
          { type: 'avalon.bots.markAllBotsViewed', gameSequence: session.state.gameSequence },
          'host',
        );
      // 三段式：全员查看齐后房主开始游戏，才进夜晚并排开局播报。
      send({ type: 'avalon.game.begin', gameSequence: session.state.gameSequence });
      // 开局播报由房主 ack（测试模拟房主已播完）。
      if (session.state.isAudioPlaying) send(currentAck(), 'host');
    },
    /** 步进转场后的播报由房主 ack。 */
    ackAudio() {
      if (session.state.isAudioPlaying) send(currentAck(), 'host');
    },
    /** 确认当前 night 步骤的全部参与者，直到天亮（机器人席位由房主接管确认）。 */
    passNight() {
      // 开局播报先 ack（确认与 ack 顺序无关，本 helper 取先 ack 的驱动顺序）。
      if (session.state.isAudioPlaying) send(currentAck(), 'host');
      while (session.state.phase.kind === 'night') {
        const participants = currentNightActors(session.state);
        for (const seat of participants) {
          if (isBotSeat(session.state.roster, seat)) {
            send(viewNight(session.state), 'host', seat);
          } else {
            send(viewNight(session.state), seatUser(seat));
          }
        }
        // 每步转场都排播报，ack 后才能继续。
        if (session.state.isAudioPlaying) send(currentAck(), 'host');
      }
    },
    setNow(ms: number) {
      session.setNow(ms);
    },
    /** Sends a command through the system (effect-driven) channel. */
    sendSystem(command: AvalonCommand, effectId = 'settle-effect') {
      session.sendAs(command, session.systemContext(effectId));
    },
    /** Raw decision through the system channel, without applying it. */
    decideSystem(command: AvalonCommand, effectId = 'settle-effect') {
      return session.decideAs(command, session.systemContext(effectId));
    },
    leaderUser() {
      return seatUser(session.state.leaderSeat);
    },
    proposeTeam(team: readonly number[]) {
      // 提案两步：预选（锁定记录）→ 提交最终队伍；队伍随命令。
      send(
        {
          actionId: avalonActionId(session.state),
          type: 'avalon.team.preselect',
          seats: [...team],
        },
        api.leaderUser(),
      );
      send(
        { actionId: avalonActionId(session.state), type: 'avalon.team.propose', seats: [...team] },
        api.leaderUser(),
      );
    },
    voteAll(ballot: AvalonBallot) {
      for (let seat = 0; seat < numberOfPlayers; seat += 1) {
        send(
          { actionId: avalonActionId(session.state), type: 'avalon.team.vote', vote: ballot },
          seatUser(seat),
        );
      }
    },
    settleVote() {
      // The completed ballot set armed the reveal countdown; firing
      // it through the system channel settles the vote — the only
      // close since the host's manual finish was deleted.
      const phase = session.state.phase;
      if (phase.kind !== 'vote' || phase.deadlineAt === null) return;
      api.setNow(phase.deadlineAt);
      api.sendSystem({ type: 'avalon.phase.settleExpired' });
      api.settleVoteResult();
    },
    settleVoteResult() {
      const phase = session.state.phase;
      if (phase.kind !== 'voteResult' || phase.deadlineAt === null)
        throw new Error('Expected vote result countdown');
      api.setNow(phase.deadlineAt);
      api.sendSystem({ type: 'avalon.phase.settleExpired' }, 'vote-result-settle');
    },
    playAll(plays: Readonly<Record<number, AvalonPlay>>) {
      for (const [seat, play] of Object.entries(plays)) {
        send(
          { actionId: avalonActionId(session.state), type: 'avalon.quest.play', play },
          seatUser(Number(seat)),
        );
      }
    },
    settleQuest(confirm = true) {
      // Same close as settleVote, for the quest countdown.
      const phase = session.state.phase;
      if (phase.kind !== 'quest' || phase.deadlineAt === null) return;
      api.setNow(phase.deadlineAt);
      api.sendSystem({ type: 'avalon.phase.settleExpired' });
      if (confirm) api.settleQuestResult();
    },
    settleQuestResult() {
      const phase = session.state.phase;
      if (phase.kind !== 'questResult' || phase.deadlineAt === null)
        throw new Error('Expected quest result countdown');
      api.setNow(phase.deadlineAt);
      api.sendSystem({ type: 'avalon.phase.settleExpired' }, 'quest-result-settle');
    },
    /** 走完一轮：组队 → 全票赞成 → 倒计时到期结算 → 出牌 → 倒计时到期结算。 */
    passQuestRound(team: readonly number[], plays: Readonly<Record<number, AvalonPlay>>) {
      if (api.phase().kind !== 'nominate') throw new Error('expected nominate phase');
      api.proposeTeam(team);
      api.voteAll('approve');
      api.settleVote();
      if (api.phase().kind !== 'quest') throw new Error('expected quest phase');
      api.playAll(plays);
      if (api.phase().kind === 'quest') api.settleQuest();
    },
    /** 走完一轮；若进入湖仙阶段则自动走完查验（9/10 人局连续推进用）。 */
    passQuestRoundAndLady(team: readonly number[], plays: Readonly<Record<number, AvalonPlay>>) {
      api.passQuestRound(team, plays);
      if (api.phase().kind === 'lady') api.passLady();
    },
    /** 持有人查验首个可查验座位，被查验者确认。 */
    passLady() {
      const phase = api.phase();
      if (phase.kind !== 'lady') throw new Error('expected lady phase');
      const pick = Array.from({ length: numberOfPlayers }, (_, seat) => seat).find(
        (seat) => seat !== phase.holderSeat && !phase.examinedSeats.includes(seat),
      );
      if (pick === undefined) throw new Error('no lady target available');
      send(
        { actionId: avalonActionId(session.state), type: 'avalon.lady.check', seat: pick },
        seatUser(phase.holderSeat),
      );
      send(
        { actionId: avalonActionId(session.state), type: 'avalon.lady.acknowledge' },
        seatUser(phase.holderSeat),
      );
    },
    accuse(target: number) {
      send(
        { actionId: avalonActionId(session.state), type: 'avalon.assassin.accuse', seat: target },
        seatUser(api.seatOfRole('assassin')),
      );
    },
    earlyStrike(target: number) {
      send(
        {
          actionId: avalonActionId(session.state),
          type: 'avalon.assassin.earlyStrike',
          seat: target,
        },
        seatUser(api.seatOfRole('assassin')),
      );
    },
  };
  return api;
}
