/**
 * Avalon scheduled settlement, end to end through the real Durable Object:
 * arming a reveal countdown parks an `avalon.settle.due` row in the effect
 * outbox with `available_at` at the deadline and the room alarm set to it;
 * when the alarm fires, the effect settles the phase through the internal
 * system command — no client needs to submit a timeout. Races with the
 * client timeout path and repeated alarms settle exactly once.
 */

import {
  AVALON_STATE_CODEC,
  avalonActionId,
  type AvalonPublicCommand,
  type AvalonState,
  getAvalonNightParticipants,
  projectAvalonStateForUser,
} from '@game-judge/game-engine/games/avalon/public';
import { runInDurableObject } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { checkSettleArming } from '../../../../test/settleArming';
import type { GameRoomRuntime as GameRoom } from '../../../platform/room/GameRoomRuntime';
import type { DispatchRoomResult, InitializeRoomResult } from '../../../platform/room/types';
import { viewNightCommand } from './avalonNightCommand';

const ROOM_CODE = '1234';
const HOST = 'avalon-host';
const CONFIG = { numberOfPlayers: 5, voteMode: 'public', vetoLimit: 5 } as const;
const seatUser = (seat: number) => (seat === 0 ? HOST : `u${seat}`);

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM user_event_inbox').run();
  await env.DB.prepare('DELETE FROM room_participants').run();
  await env.DB.prepare('DELETE FROM room_game_starts').run();
  await env.DB.prepare('DELETE FROM rooms').run();
  await env.DB.prepare(
    "DELETE FROM users WHERE id IN ('avalon-host', 'u1', 'u2', 'u3', 'u4')",
  ).run();
  await env.DB.prepare(
    "INSERT INTO users (id) VALUES ('avalon-host'), ('u1'), ('u2'), ('u3'), ('u4')",
  ).run();
});

afterEach(deleteCurrentRoomAlarms);

function getStub(): DurableObjectStub<GameRoom> {
  return env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
}

function roomIdentity(stub: DurableObjectStub<GameRoom>) {
  return { roomCode: ROOM_CODE, roomId: stub.id.toString(), creationId: 'creation-1' };
}

async function initialize(stub: DurableObjectStub<GameRoom>): Promise<InitializeRoomResult> {
  return initializeTestRoom(stub, {
    ...roomIdentity(stub),
    gameType: 'avalon',
    hostUserId: HOST,
    config: CONFIG,
  });
}

let commandSeq = 0;

async function dispatch(
  stub: DurableObjectStub<GameRoom>,
  actorUserId: string,
  command: AvalonPublicCommand,
  commandId = `cmd-${++commandSeq}`,
): Promise<DispatchRoomResult> {
  return stub.dispatchUserCommand({
    ...roomIdentity(stub),
    commandId,
    actorUserId,
    controlledSeat: null,
    command,
  });
}

function requireCommitted(result: DispatchRoomResult) {
  if (result.kind !== 'decided') {
    throw new Error(`Expected decided command, received ${result.reason}`);
  }
  if (result.result.kind !== 'committed') {
    throw new Error(`Expected committed command, received ${result.result.reason}`);
  }
  if (result.result.outcome.kind !== 'success') {
    throw new Error(`Expected success outcome, received ${result.result.outcome.reason}`);
  }
  return result.result.snapshot;
}

async function send(
  stub: DurableObjectStub<GameRoom>,
  actorUserId: string,
  command: AvalonPublicCommand,
): Promise<void> {
  requireCommitted(await dispatch(stub, actorUserId, command));
}

async function readState(stub: DurableObjectStub<GameRoom>): Promise<AvalonState> {
  const snapshot = await stub.getSnapshot(roomIdentity(stub));
  if (snapshot === null) throw new Error('Expected a room snapshot');
  return AVALON_STATE_CODEC.parse(snapshot.state);
}

async function ackAudio(stub: DurableObjectStub<GameRoom>): Promise<void> {
  let state = await readState(stub);
  while (state.isAudioPlaying) {
    await send(stub, HOST, { type: 'avalon.audio.ack', audioBatchId: state.audioBatchId });
    state = await readState(stub);
  }
}

async function nominationRoom(stub: DurableObjectStub<GameRoom>): Promise<AvalonState> {
  await initialize(stub);
  for (let seat = 0; seat < 5; seat += 1) {
    await send(stub, seatUser(seat), {
      type: 'room.seat.take',
      seat,
      profile: { displayName: `P${seat}` },
    });
  }
  await send(stub, HOST, { type: 'avalon.roles.assign', gameSequence: 0 });
  const { gameSequence } = await readState(stub);
  for (let seat = 0; seat < 5; seat += 1) {
    await send(stub, seatUser(seat), { type: 'avalon.role.viewed', gameSequence });
  }
  await send(stub, HOST, { type: 'avalon.game.begin', gameSequence: 1 });
  await ackAudio(stub);
  let state = await readState(stub);
  while (state.phase.kind === 'night') {
    for (const seat of getAvalonNightParticipants(state.roles, state.phase.steps.current!.stepId)) {
      await send(stub, seatUser(seat), viewNightCommand(state));
    }
    await ackAudio(stub);
    state = await readState(stub);
  }
  return state;
}

/** Five seated humans driven to an armed vote countdown in round 1. */
async function armedVoteRoom(stub: DurableObjectStub<GameRoom>): Promise<AvalonState> {
  let state = await nominationRoom(stub);
  await send(stub, seatUser(state.leaderSeat), {
    actionId: avalonActionId(state),
    type: 'avalon.team.preselect',
    seats: [0, 1],
  });
  await send(stub, seatUser(state.leaderSeat), {
    actionId: avalonActionId(state),
    type: 'avalon.team.propose',
    seats: [0, 1],
  });
  const actionId = avalonActionId(await readState(stub));
  for (let seat = 0; seat < 5; seat += 1) {
    await send(stub, seatUser(seat), { actionId, type: 'avalon.team.vote', vote: 'approve' });
  }
  state = await readState(stub);
  if (state.phase.kind !== 'vote' || state.phase.deadlineAt === null) {
    throw new Error('Expected an armed vote countdown');
  }
  return state;
}

interface SettleRow {
  readonly business_key: string;
  readonly available_at: number;
  readonly status: string;
  readonly payload_json: string;
}

async function readSettleRow(
  stub: DurableObjectStub<GameRoom>,
  phase: 'vote' | 'quest' | 'voteResult' | 'questResult',
): Promise<SettleRow | null> {
  let row: SettleRow | null = null;
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    const rows = state.storage.sql
      .exec(
        `SELECT business_key, available_at, status, payload_json FROM effect_outbox
         WHERE effect_type = 'avalon.settle.due' AND business_key LIKE ?`,
        `%:${phase}:%`,
      )
      .toArray();
    row = rows.length === 0 ? null : (rows[0] as unknown as SettleRow);
  });
  return row;
}

async function readAlarm(stub: DurableObjectStub<GameRoom>): Promise<number | null> {
  let alarm: number | null = null;
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    alarm = await state.storage.getAlarm();
  });
  return alarm;
}

/**
 * Moves one armed countdown into the past: the persisted phase deadline,
 * the outbox row's delivery time, and the deadline pinned inside the
 * effect payload all shift together, exactly as time passing would leave
 * them — only the wall clock differs.
 */
async function fastForwardArmedCountdown(
  stub: DurableObjectStub<GameRoom>,
  phase: 'vote' | 'quest' | 'voteResult' | 'questResult',
  pastDeadlineAt: number,
): Promise<void> {
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    const roomRow = state.storage.sql
      .exec<{ game_state: string }>('SELECT game_state FROM room_state WHERE id = 1')
      .one();
    const gameState = JSON.parse(roomRow.game_state) as {
      phase: { deadlineAt: number | null };
    };
    gameState.phase.deadlineAt = pastDeadlineAt;
    state.storage.sql.exec(
      'UPDATE room_state SET game_state = ? WHERE id = 1',
      JSON.stringify(gameState),
    );
    const effectRow = state.storage.sql
      .exec<{ payload_json: string }>(
        `SELECT payload_json FROM effect_outbox
         WHERE effect_type = 'avalon.settle.due' AND business_key LIKE ?`,
        `%:${phase}:%`,
      )
      .one();
    const payload = JSON.parse(effectRow.payload_json) as {
      payload: { deadlineAt: number };
    };
    payload.payload.deadlineAt = pastDeadlineAt;
    state.storage.sql.exec(
      `UPDATE effect_outbox SET available_at = ?, payload_json = ?
       WHERE effect_type = 'avalon.settle.due' AND business_key LIKE ?`,
      pastDeadlineAt,
      JSON.stringify(payload),
      `%:${phase}:%`,
    );
    await state.storage.setAlarm(pastDeadlineAt);
  });
}

async function fireAlarm(stub: DurableObjectStub<GameRoom>): Promise<void> {
  await runInDurableObject(stub, async (instance: GameRoom) => {
    await instance.alarm();
  });
}

describe('Avalon scheduled settle (Durable Object)', () => {
  it('locks the first preselection across two pages but permits a different final team', async () => {
    const stub = getStub();
    const state = await nominationRoom(stub);
    const leader = seatUser(state.leaderSeat);
    const first = {
      type: 'avalon.team.preselect',
      actionId: avalonActionId(state),
      seats: [0, 1],
    } as const;
    const late = { ...first, seats: [1, 2] };
    requireCommitted(await dispatch(stub, leader, first, 'page-a'));
    const locked = await stub.getSnapshot(roomIdentity(stub));
    expect(await dispatch(stub, leader, first, 'page-a')).toMatchObject({
      kind: 'decided',
      isReplay: true,
      result: { kind: 'committed' },
    });
    expect(await dispatch(stub, leader, late, 'page-b')).toMatchObject({
      kind: 'decided',
      isReplay: false,
      result: { kind: 'rejected', reason: 'avalon_phase_invalid' },
    });
    expect(await stub.getSnapshot(roomIdentity(stub))).toEqual(locked);
    expect((await readState(stub)).phase).toMatchObject({ preselectedSeats: [0, 1] });
    await send(stub, leader, { ...late, type: 'avalon.team.propose' });
    expect((await readState(stub)).phase).toMatchObject({ kind: 'vote', proposedSeats: [1, 2] });
  });
  it('distinguishes a receipt replay from a delayed first delivery after renomination', async () => {
    const stub = getStub();
    const first = await armedVoteRoom(stub);
    const reject = Object.freeze({
      type: 'avalon.team.vote',
      vote: 'reject',
      actionId: avalonActionId(first),
    } as const);
    const approve = Object.freeze({ ...reject, vote: 'approve' } as const);
    const original = requireCommitted(await dispatch(stub, HOST, reject, 'original'));
    const originalState = AVALON_STATE_CODEC.parse(original.state);
    expect(originalState.phase).toMatchObject({ kind: 'vote', ballots: { 0: 'reject' } });
    expect(projectAvalonStateForUser(originalState, HOST)).toMatchObject({
      mySeat: 0,
      myBallot: 'reject',
      ballots: null,
    });
    for (const seat of [1, 2]) await send(stub, seatUser(seat), reject);
    await fastForwardArmedCountdown(stub, 'vote', Date.now() - 1000);
    await fireAlarm(stub);
    await fastForwardArmedCountdown(stub, 'voteResult', Date.now() - 1000);
    await fireAlarm(stub);
    const next = await readState(stub);
    const proposal = { actionId: avalonActionId(next), seats: [1, 2] };
    await send(stub, seatUser(next.leaderSeat), { type: 'avalon.team.preselect', ...proposal });
    await send(stub, seatUser(next.leaderSeat), { type: 'avalon.team.propose', ...proposal });
    const before = await stub.getSnapshot(roomIdentity(stub));
    const replay = await dispatch(stub, HOST, reject, 'original');
    expect(replay).toMatchObject({ kind: 'decided', isReplay: true });
    const current = requireCommitted(replay);
    expect(current).toEqual(before);
    expect(projectAvalonStateForUser(AVALON_STATE_CODEC.parse(current.state), HOST)).toMatchObject({
      phase: 'vote',
      proposedSeats: [1, 2],
      myBallot: null,
      ballots: null,
    });
    expect(await dispatch(stub, HOST, approve, 'delayed')).toMatchObject({
      kind: 'decided',
      isReplay: false,
      result: { kind: 'rejected', reason: 'avalon_phase_invalid' },
    });
    expect(await stub.getSnapshot(roomIdentity(stub))).toEqual(before);
    expect(await readSettleRow(stub, 'vote')).toBeNull();
    await send(stub, HOST, { ...approve, actionId: avalonActionId(await readState(stub)) });
    expect((await readState(stub)).phase).toMatchObject({
      kind: 'vote',
      ballots: { 0: 'approve' },
    });
  });

  it('parks the settle effect at the deadline and settles the vote on alarm', async () => {
    const stub = getStub();
    const armed = await armedVoteRoom(stub);
    if (armed.phase.kind !== 'vote' || armed.phase.deadlineAt === null) {
      throw new Error('Expected an armed vote countdown');
    }
    const deadlineAt = armed.phase.deadlineAt;

    const row = await readSettleRow(stub, 'vote');
    expect(row).not.toBeNull();
    await checkSettleArming(armed, JSON.parse(row!.payload_json), {
      gameSequence: armed.gameSequence + 1,
      phase: 'quest',
      round: 2,
      deadlineAt: deadlineAt + 1,
    });
    expect(row?.available_at).toBe(deadlineAt);
    expect(row?.status).toBe('pending');
    expect(row?.business_key).toBe(
      `avalon:settle:${armed.gameSequence}:vote:${armed.phase.round}:${deadlineAt}`,
    );
    // Flush any immediate effects left by earlier commands; afterwards
    // the only pending wake-up is the settle deadline itself.
    await fireAlarm(stub);
    expect(await readAlarm(stub)).toBe(deadlineAt);
    expect((await readState(stub)).phase.kind).toBe('vote');

    const revisionBefore = (await stub.getSnapshot(roomIdentity(stub)))?.revision;
    await fastForwardArmedCountdown(stub, 'vote', Date.now() - 1000);
    await fireAlarm(stub);

    const settled = await readState(stub);
    expect(settled.phase.kind).toBe('voteResult');
    expect(settled.lastVoteResult?.approveCount).toBe(5);
    expect(await readSettleRow(stub, 'vote')).toBeNull();
    const revisionAfter = (await stub.getSnapshot(roomIdentity(stub)))?.revision;
    expect(revisionAfter).toBe((revisionBefore ?? 0) + 1);

    // A repeated alarm never settles twice.
    await fireAlarm(stub);
    expect((await readState(stub)).phase.kind).toBe('voteResult');
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(revisionAfter);
  });

  it('settles the quest on alarm at the quest arming point', async () => {
    const stub = getStub();
    await armedVoteRoom(stub);
    // No manual finish exists: the armed vote countdown settles on alarm.
    await fastForwardArmedCountdown(stub, 'vote', Date.now() - 1000);
    await fireAlarm(stub);
    await fastForwardArmedCountdown(stub, 'voteResult', Date.now() - 1000);
    await fireAlarm(stub);
    await send(stub, seatUser(0), {
      actionId: avalonActionId(await readState(stub)),
      type: 'avalon.quest.play',
      play: 'success',
    });
    await send(stub, seatUser(1), {
      actionId: avalonActionId(await readState(stub)),
      type: 'avalon.quest.play',
      play: 'success',
    });
    const armed = await readState(stub);
    if (armed.phase.kind !== 'quest' || armed.phase.deadlineAt === null) {
      throw new Error('Expected an armed quest countdown');
    }
    const row = await readSettleRow(stub, 'quest');
    expect(row?.available_at).toBe(armed.phase.deadlineAt);
    expect(row?.business_key).toBe(
      `avalon:settle:${armed.gameSequence}:quest:${armed.phase.round}:${armed.phase.deadlineAt}`,
    );

    await fastForwardArmedCountdown(stub, 'quest', Date.now() - 1000);
    await fireAlarm(stub);
    const settled = await readState(stub);
    expect(settled.phase.kind).toBe('questResult');
    expect(settled.questResults[0]).toBe('success');
    expect(await readSettleRow(stub, 'quest')).toBeNull();
    await fastForwardArmedCountdown(stub, 'questResult', Date.now() - 1000);
    await fireAlarm(stub);
    expect((await readState(stub)).phase.kind).toBe('nominate');
  });

  it('advances the automatically approved final team only after its result deadline', async () => {
    const stub = getStub();
    await armedVoteRoom(stub);
    for (let proposal = 0; proposal < 4; proposal += 1) {
      for (let seat = 0; seat < 5; seat += 1) {
        await send(stub, seatUser(seat), {
          actionId: avalonActionId(await readState(stub)),
          type: 'avalon.team.vote',
          vote: 'reject',
        });
      }
      await fastForwardArmedCountdown(stub, 'vote', Date.now() - 1000);
      await fireAlarm(stub);
      const result = await readState(stub);
      expect(result.phase.kind).toBe('voteResult');
      expect(result.xpSettled).toBe(false);
      await fastForwardArmedCountdown(stub, 'voteResult', Date.now() - 1000);
      await fireAlarm(stub);
      const next = await readState(stub);
      expect(next.phase.kind).toBe('nominate');
      await send(stub, seatUser(next.leaderSeat), {
        actionId: avalonActionId(await readState(stub)),
        type: 'avalon.team.preselect',
        seats: [0, 1],
      });
      await send(stub, seatUser(next.leaderSeat), {
        actionId: avalonActionId(await readState(stub)),
        type: 'avalon.team.propose',
        seats: [0, 1],
      });
    }
    const automatic = await readState(stub);
    expect(automatic.phase.kind).toBe('voteResult');
    expect(automatic.lastVoteResult).toMatchObject({
      automatic: true,
      approved: true,
      ballots: {},
    });
    expect(await readSettleRow(stub, 'voteResult')).not.toBeNull();
    await fireAlarm(stub);
    expect((await readState(stub)).phase.kind).toBe('voteResult');
    await fastForwardArmedCountdown(stub, 'voteResult', Date.now() - 1000);
    await fireAlarm(stub);
    expect(await readState(stub).then((state) => state.phase)).toMatchObject({
      kind: 'quest',
      automatic: true,
    });
    await fireAlarm(stub);
    expect((await readState(stub)).phase.kind).toBe('quest');
  });

  it('does not double-settle a parked row after the game is aborted', async () => {
    const stub = getStub();
    await armedVoteRoom(stub);
    // Aborting returns the room to the lobby and leaves the parked
    // vote settle row behind — its arming no longer exists, so the
    // row's later delivery must no-op instead of settling anything.
    await ackAudio(stub);
    const current = await readState(stub);
    await send(stub, HOST, {
      type: 'avalon.game.restart',
      gameSequence: current.gameSequence,
      wasEnded: false,
    });
    const aborted = await readState(stub);
    expect(aborted.phase.kind).toBe('lobby');
    expect(await readSettleRow(stub, 'vote')).not.toBeNull();
    const revisionAfterAbort = (await stub.getSnapshot(roomIdentity(stub)))?.revision;

    await fastForwardQuestPhaseDeadlineFree(stub);
    await fireAlarm(stub);
    expect((await readState(stub)).phase.kind).toBe('lobby');
    expect((await stub.getSnapshot(roomIdentity(stub)))?.revision).toBe(revisionAfterAbort);
    expect(await readSettleRow(stub, 'vote')).toBeNull();
  });
});

/** Makes the parked settle row due; the phase it pinned no longer exists. */
async function fastForwardQuestPhaseDeadlineFree(stub: DurableObjectStub<GameRoom>): Promise<void> {
  await runInDurableObject(stub, async (_instance: GameRoom, state) => {
    state.storage.sql.exec(
      `UPDATE effect_outbox SET available_at = ? WHERE effect_type = 'avalon.settle.due'`,
      Date.now() - 1000,
    );
    await state.storage.setAlarm(Date.now() - 1000);
  });
}
