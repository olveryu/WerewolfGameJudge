/**
 * Werewolf Worker settle effect: scheduled settlement of an armed
 * deadline through the shared settle.due delivery chain.
 *
 * The per-game residue under test: the effect schema, the outbox
 * business key / delivery time derived from the pin, the staleness
 * gate (`readArmedDeadline` compared field by field against the pin),
 * and the superseded-rejection set. The internal decide is the real
 * engine, so a current delivery settles for real.
 */

import {
  type GameState,
  GameStatus,
  projectWerewolfStateForUser,
  readArmedDeadline,
  REASON_DEADLINE_NOT_REACHED,
  REASON_PHASE_NOT_EXPIRABLE,
  type SheriffAction,
  sheriffCommand,
  type WerewolfEffect,
  type WerewolfInternalCommand,
  type WerewolfPublicCommand,
  type WerewolfSettleDueEffect,
} from '@game-judge/game-engine/games/werewolf/public';
import { createRoomCommandResult } from '@game-judge/game-engine/platform/protocol/commandResult';
import { STEP_SKIP_ACTION_KEY } from '@game-judge/game-engine/platform/steps';
import { env, evictDurableObject, runInDurableObject } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { deleteCurrentRoomAlarms } from '../../../../test/clearRoomAlarms';
import { initializeTestRoom } from '../../../../test/initializeTestRoom';
import { checkSettleArming } from '../../../../test/settleArming';
import type { WorkerEffectContext } from '../../../platform/gameModules/workerModule';
import type { GameRoomRuntime } from '../../../platform/room/GameRoomRuntime';
import { handleWerewolfEffect, werewolfEffectSchema } from '../effects';
import { werewolfWorkerModule } from '../module';

const DEADLINE_AT = 6000;
afterEach(deleteCurrentRoomAlarms);

function baseState(): GameState {
  const created = werewolfWorkerModule.createInitialState(
    { templateRoles: ['wolf', 'wolf', 'seer', 'hunter', 'villager'] },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1, commandId: 'create' },
  );
  if (created.kind !== 'created') throw new Error(created.reason);
  return {
    ...created.state,
    players: {
      0: { seat: 0, role: 'wolf' },
      1: { seat: 1, role: 'wolf' },
      2: { seat: 2, role: 'seer' },
      3: { seat: 3, role: 'hunter' },
      4: { seat: 4, role: 'villager' },
    },
    roster: {
      0: { seat: 0, userId: 'host', profile: { displayName: 'Host' } },
      1: { seat: 1, userId: 'u1', profile: { displayName: 'U1' } },
      2: { seat: 2, userId: 'u2', profile: { displayName: 'U2' } },
      3: { seat: 3, userId: 'u3', profile: { displayName: 'U3' } },
      4: { seat: 4, userId: 'u4', profile: { displayName: 'U4' } },
    },
    roleViewedSeats: [0, 1, 2, 3, 4],
    gameSequence: 2,
  };
}

function dispatchPublicFixture(
  state: GameState,
  command: WerewolfPublicCommand,
  userId: string,
  nowMs: number,
  onArmed?: (effect: WerewolfSettleDueEffect) => void,
): GameState {
  const decision = werewolfWorkerModule.decidePublic(state, command, {
    actor: { kind: 'user', userId },
    controlledSeat: null,
    nowMs,
    commandId: `fixture:${command.type}:${userId}`,
    randomSeed: 'settle-effect-fixture',
  });
  if (decision.kind === 'reject') throw new Error(`Fixture command rejected: ${decision.reason}`);
  if (decision.outcome.kind === 'domainRejected') {
    throw new Error(`Fixture command rejected: ${decision.outcome.reason}`);
  }
  for (const effect of decision.effects)
    if (effect.type === 'werewolf.settle.due') onArmed?.(effect);
  return decision.state;
}

function acknowledgeFixtureAudio(state: GameState, nowMs: number): GameState {
  return dispatchPublicFixture(
    state,
    { type: 'werewolf.audio.ack', audioBatchId: state.audioBatchId },
    'host',
    nowMs,
  );
}

/** Use the current commands to arm the real shared wolf-vote deadline. */
function armedWolfVoteState(onArmed?: (effect: WerewolfSettleDueEffect) => void): GameState {
  const ready = baseState();
  let state = dispatchPublicFixture(
    { ...ready, status: GameStatus.Ready },
    { type: 'werewolf.game.begin', gameSequence: ready.gameSequence },
    'host',
    1000,
  );
  state = acknowledgeFixtureAudio(state, 1000);
  const current = state.nightState?.slice.current;
  if (current?.stepId !== 'wolfKill') throw new Error('Expected the wolf-vote step');
  for (const userId of ['host', 'u1']) {
    state = dispatchPublicFixture(
      state,
      {
        type: 'werewolf.step.submit',
        gameSequence: state.gameSequence,
        submission: { ...current, actionKey: 'wolfKill', seats: [4] },
      },
      userId,
      1000,
      onArmed,
    );
  }
  if (state.nightState?.slice.deadlineMs !== DEADLINE_AT) {
    throw new Error('Expected an armed wolf-vote deadline');
  }
  return state;
}

function completedNightState(): GameState {
  let state = armedWolfVoteState();
  const settled = werewolfWorkerModule.decideInternal(
    state,
    { type: 'werewolf.phase.settleExpired' },
    {
      actor: { kind: 'system', effectId: 'fixture-settle' },
      controlledSeat: null,
      nowMs: DEADLINE_AT,
      commandId: 'fixture:settle',
      randomSeed: 'settle-effect-fixture',
    },
  );
  if (settled.kind === 'reject') throw new Error(`Fixture settle rejected: ${settled.reason}`);
  state = settled.state;
  for (let transition = 0; transition < 10; transition += 1) {
    if (state.isAudioPlaying) {
      state = acknowledgeFixtureAudio(state, DEADLINE_AT);
      continue;
    }
    if (state.status === GameStatus.Day) return state;
    const current = state.nightState?.slice.current;
    if (current?.stepId !== 'hunterConfirm' && current?.stepId !== 'seerCheck') {
      throw new Error(`Unexpected fixture step: ${String(current?.stepId)}`);
    }
    state = dispatchPublicFixture(
      state,
      {
        type: 'werewolf.step.submit',
        gameSequence: state.gameSequence,
        submission: {
          ...current,
          actionKey: current.stepId === 'hunterConfirm' ? 'hunterConfirm' : STEP_SKIP_ACTION_KEY,
        },
      },
      current.stepId === 'hunterConfirm' ? 'u3' : 'u2',
      DEADLINE_AT,
    );
  }
  throw new Error('Fixture night did not reach the sheriff election');
}

/** Day sheriff first vote, optionally still waiting for seat 2. */
function sheriffVoteState(armed = true): GameState {
  return {
    ...completedNightState(),
    sheriffElection: {
      phase: 'firstVote',
      decisionSerial: 3,
      registeredSeats: [0, 1],
      withdrawnSeats: [],
      completedRounds: [],
      candidateSeats: [0, 1],
      eligibleVoterSeats: [2, 3, 4],
      ballots: armed ? { 2: 0, 3: 0, 4: 1 } : { 3: 0, 4: 1 },
      ...(armed ? { deadline: DEADLINE_AT } : {}),
    },
  };
}

function settleEffectFor(
  state: GameState,
  overrides: Partial<WerewolfSettleDueEffect['payload']> = {},
): WerewolfEffect {
  const armed = readArmedDeadline(state);
  if (armed === null) throw new Error('Expected an armed deadline carrier');
  return werewolfEffectSchema.parse({
    type: 'werewolf.settle.due',
    payload: { gameSequence: state.gameSequence, ...armed, ...overrides },
  });
}

/** Effect context whose dispatchInternal runs the real engine internal decide. */
function settleContext(state: GameState, nowMs = DEADLINE_AT) {
  const box: {
    current: GameState;
    commands: WerewolfInternalCommand[];
    effects: WerewolfEffect[];
  } = {
    current: state,
    commands: [],
    effects: [],
  };
  const context: WorkerEffectContext<GameState, WerewolfInternalCommand> = {
    bindings: env,
    effectId: 'settle-effect',
    state,
    roomIdentity: { roomId: 'werewolf-room', roomCode: '1234', creationId: 'werewolf-creation' },
    createdRevision: 10,
    deliveryAttemptCount: 1,
    publishUserEvent: vi.fn(async () => undefined),
    dispatchInternal: (commandId, command) => {
      box.commands.push(command);
      const decision = werewolfWorkerModule.decideInternal(box.current, command, {
        actor: { kind: 'system', effectId: 'settle-effect' },
        controlledSeat: null,
        nowMs,
        commandId,
        randomSeed: commandId,
      });
      if (decision.kind === 'reject') {
        return Promise.resolve({ kind: 'rejected', commandId, reason: decision.reason });
      }
      box.current = decision.state;
      box.effects.push(...decision.effects);
      return Promise.resolve(
        createRoomCommandResult({
          kind: 'committed',
          commandId,
          state: decision.state,
          revision: 11,
          outcome: { kind: 'success' },
        }),
      );
    },
  };
  return { context, box };
}

describe('Werewolf settle effect', () => {
  it.each([
    ['empty', 0, 'noCandidates'],
    ['single', 0, 'elected'],
    ['speech-interrupt', 0, 'selfDestruct'],
    ['vote-interrupt', 0, 'selfDestruct'],
    ['runoff-withdraw', 1, 'elected'],
    ['runoff-interrupt', 1, 'selfDestruct'],
    ['first', 1, 'elected'],
    ['tie', 2, 'runoffTie'],
    ['runoff', 2, 'elected'],
  ] as const)('delivers the emitted deadlines after reload: %s', async (path, rounds, outcome) => {
    let state = completedNightState();
    let now = DEADLINE_AT;
    const pending: WerewolfEffect[] = [];
    const seen = new Set<number>();
    const act = (action: SheriffAction, userId = 'host') => {
      state = dispatchPublicFixture(state, sheriffCommand(state, action), userId, now, (effect) =>
        pending.push(effect),
      );
    };
    const deliver = async (expected: string) => {
      const effect = werewolfEffectSchema.parse(JSON.parse(JSON.stringify(pending.shift())));
      if (effect.type !== 'werewolf.settle.due') throw new Error('Expected emitted deadline');
      state = werewolfWorkerModule.parseState(JSON.parse(JSON.stringify(state)));
      expect(readArmedDeadline(state)).toEqual({
        phase: effect.payload.phase,
        phaseRevision: effect.payload.phaseRevision,
        deadlineAt: effect.payload.deadlineAt,
      });
      expect(seen.has(effect.payload.phaseRevision)).toBe(false);
      seen.add(effect.payload.phaseRevision);
      now = effect.payload.deadlineAt;
      const stale = settleContext({ ...state, gameSequence: state.gameSequence + 1 }, now);
      await handleWerewolfEffect(effect, stale.context);
      expect(stale.box.commands).toHaveLength(0);
      const current = settleContext(state, now);
      await handleWerewolfEffect(effect, current.context);
      expect(current.box.commands).toHaveLength(1);
      state = current.box.current;
      expect(state.sheriffElection?.phase).toBe(expected);
      pending.push(...current.box.effects);
      const duplicate = settleContext(state, now);
      await handleWerewolfEffect(effect, duplicate.context);
      expect(duplicate.box.commands).toHaveLength(0);
    };
    const advance = () => act({ type: 'werewolf.sheriff.advance' });
    const interrupt = () => act({ type: 'werewolf.sheriff.endBySelfDestruct' });
    const vote = async (tie: boolean) => {
      const serial = state.sheriffElection?.decisionSerial;
      for (const [user, targetSeat] of [
        ['u2', 0],
        ['u3', 1],
        ['u4', 1],
        ['u4', tie ? null : 0],
      ] as const) {
        act({ type: 'werewolf.sheriff.vote', targetSeat }, user);
        expect(state.sheriffElection?.decisionSerial).toBe(serial);
      }
      await deliver('result');
    };
    if (path !== 'empty') act({ type: 'werewolf.sheriff.register' });
    if (path !== 'empty' && path !== 'single') act({ type: 'werewolf.sheriff.register' }, 'u1');
    advance();
    if (path === 'speech-interrupt') interrupt();
    else if (path !== 'empty') {
      advance();
      if (path === 'vote-interrupt') interrupt();
      else if (path !== 'single') {
        await vote(path !== 'first');
        if (path !== 'first') {
          await deliver('runoffSpeech');
          if (path === 'runoff-withdraw') act({ type: 'werewolf.sheriff.withdraw' }, 'u1');
          advance();
          if (path === 'runoff-interrupt') interrupt();
          else if (path !== 'runoff-withdraw') await vote(path === 'tie');
        }
      }
    }
    await deliver('completed');
    expect(state.status).toBe(GameStatus.Ended);
    expect(state.sheriffElection?.completedRounds).toHaveLength(rounds);
    expect(state.sheriffElectionResult).toEqual(
      outcome === 'elected'
        ? { kind: 'elected', sheriffSeat: 0 }
        : { kind: 'noSheriff', reason: outcome },
    );
    expect(pending.map((effect) => effect.type)).toEqual(['werewolf.game.ended']);
  });

  it('validates the settle payload strictly', () => {
    expect(settleEffectFor(armedWolfVoteState()).type).toBe('werewolf.settle.due');
    expect(settleEffectFor(sheriffVoteState()).type).toBe('werewolf.settle.due');
    const invalid = [
      { gameSequence: 2, phase: 'wolfKill', deadlineAt: DEADLINE_AT },
      { gameSequence: 2, phase: 'notAStep', phaseRevision: 1, deadlineAt: DEADLINE_AT },
      { gameSequence: -1, phase: 'wolfKill', phaseRevision: 1, deadlineAt: DEADLINE_AT },
      { gameSequence: 2, phase: 'wolfKill', phaseRevision: 1, deadlineAt: DEADLINE_AT, extra: 1 },
      { gameSequence: 2, phase: 'wolfKill', phaseRevision: 1 },
    ];
    for (const payload of invalid) {
      expect(werewolfEffectSchema.safeParse({ type: 'werewolf.settle.due', payload }).success).toBe(
        false,
      );
    }
  });

  it('keys settle effects by arming identity and delivers them at the deadline', () => {
    const state = armedWolfVoteState();
    const effect = settleEffectFor(state);
    const businessContext = { originCommandId: 'vote-1', createdRevision: 10 };
    expect(werewolfWorkerModule.getEffectBusinessKey(effect, businessContext)).toBe(
      `werewolf:settle:2:wolfKill:${DEADLINE_AT}:${state.nightState?.slice.current?.serial}`,
    );
    expect(werewolfWorkerModule.getEffectDeliveryAt?.(effect, businessContext)).toBe(DEADLINE_AT);
    const ended: WerewolfEffect = {
      type: 'werewolf.game.ended',
      payload: { roomCode: '1234', participants: [] },
    };
    expect(werewolfWorkerModule.getEffectDeliveryAt?.(ended, businessContext)).toBeNull();
  });

  it('settles the armed wolf vote through the internal system command', async () => {
    const state = armedWolfVoteState();
    const { context, box } = settleContext(state);
    await handleWerewolfEffect(settleEffectFor(state), context);
    expect(box.commands).toEqual([{ type: 'werewolf.phase.settleExpired' }]);
    expect(box.current.nightState?.slice.current).not.toEqual(state.nightState?.slice.current);
  });

  it('keeps the original sheriff alarm through revisions and closes ballots before delivery', () => {
    const armed = sheriffVoteState();
    const onArmed = vi.fn();
    const command = sheriffCommand(armed, { type: 'werewolf.sheriff.vote', targetSeat: null });
    const changed = dispatchPublicFixture(armed, command, 'u2', DEADLINE_AT - 1, onArmed);
    expect(changed.sheriffElection).toMatchObject({ deadline: DEADLINE_AT, ballots: { 2: null } });
    expect(onArmed).not.toHaveBeenCalled();
    for (const nowMs of [DEADLINE_AT, DEADLINE_AT + 100]) {
      expect(
        werewolfWorkerModule.decidePublic(
          changed,
          { ...command, targetSeat: 1 },
          {
            actor: { kind: 'user', userId: 'u2' },
            controlledSeat: null,
            nowMs,
            commandId: 'late',
            randomSeed: 'late',
          },
        ).kind,
      ).toBe('reject');
    }
  });

  it('does not let a late host retry settle a new game or the following result display', async () => {
    const vote = sheriffVoteState();
    const { retryDecisionId } = projectWerewolfStateForUser(vote, 'host').display;
    if (!retryDecisionId) throw new Error('Expected an armed vote');
    expect(projectWerewolfStateForUser(vote, 'u2').display.retryDecisionId).toBeUndefined();
    const closing = settleContext(vote);
    await handleWerewolfEffect(settleEffectFor(vote), closing.context);
    const result = closing.box.current;
    expect(result.sheriffElection).toMatchObject({ phase: 'result', deadline: 11000 });
    for (const current of [result, { ...vote, gameSequence: vote.gameSequence + 1 }]) {
      expect(
        werewolfWorkerModule.decidePublic(
          current,
          { type: 'werewolf.phase.retrySettle', decisionId: retryDecisionId },
          {
            actor: { kind: 'user', userId: 'host' },
            controlledSeat: null,
            nowMs: 11000,
            commandId: 'late-retry',
            randomSeed: 'fixture',
          },
        ),
      ).toMatchObject({ kind: 'reject', reason: REASON_PHASE_NOT_EXPIRABLE });
    }
  });

  it('rejects a first ballot arriving for the first time in PK, but accepts a fresh vote', async () => {
    const first = sheriffVoteState(false);
    const late = sheriffCommand(first, { type: 'werewolf.sheriff.vote', targetSeat: 0 });
    const tied = dispatchPublicFixture(
      first,
      sheriffCommand(first, { type: 'werewolf.sheriff.vote', targetSeat: null }),
      'u2',
      1000,
    );
    const closing = settleContext(tied);
    await handleWerewolfEffect(settleEffectFor(tied), closing.context);
    const result = closing.box.current;
    expect(result.sheriffElection).toMatchObject({ phase: 'result', deadline: 11000 });
    const display = settleContext(result, 11000);
    await handleWerewolfEffect(settleEffectFor(result), display.context);
    const runoff = dispatchPublicFixture(
      display.box.current,
      sheriffCommand(display.box.current, { type: 'werewolf.sheriff.advance' }),
      'host',
      12000,
    );
    expect(runoff.sheriffElection).toMatchObject({ phase: 'runoffVote', ballots: {} });
    const decision = werewolfWorkerModule.decidePublic(runoff, late, {
      actor: { kind: 'user', userId: 'u2' },
      controlledSeat: null,
      nowMs: 13000,
      commandId: 'late-first-vote',
      randomSeed: 'fixture',
    });
    expect(decision).toMatchObject({ kind: 'reject', reason: 'invalid_election_phase' });
    const fresh = dispatchPublicFixture(
      runoff,
      sheriffCommand(runoff, { type: 'werewolf.sheriff.vote', targetSeat: 0 }),
      'u2',
      13001,
    );
    expect(fresh.sheriffElection).toMatchObject({ phase: 'runoffVote', ballots: { 2: 0 } });
  });

  it('rejects previous-game votes and host decisions even at the same phase', () => {
    const first = sheriffVoteState(false);
    const restarted = { ...first, gameSequence: first.gameSequence + 1 };
    for (const [userId, command] of [
      ['u2', sheriffCommand(first, { type: 'werewolf.sheriff.vote', targetSeat: 1 })],
      ['host', sheriffCommand(first, { type: 'werewolf.sheriff.endBySelfDestruct' })],
    ] as const) {
      expect(
        werewolfWorkerModule.decidePublic(restarted, command, {
          actor: { kind: 'user', userId },
          controlledSeat: null,
          nowMs: 1000,
          commandId: 'late',
          randomSeed: 'fixture',
        }),
      ).toMatchObject({ kind: 'reject', reason: 'invalid_election_phase' });
    }
  });

  it('settles the armed sheriff vote through the internal system command', async () => {
    const state = sheriffVoteState();
    const { context, box } = settleContext(state);
    await handleWerewolfEffect(settleEffectFor(state), context);
    expect(box.commands).toEqual([{ type: 'werewolf.phase.settleExpired' }]);
    expect(box.current.sheriffElection).toMatchObject({ phase: 'result', deadline: 11000 });
    const result = box.current;
    const resultEffect = werewolfEffectSchema.parse({
      type: 'werewolf.settle.due',
      payload: {
        gameSequence: result.gameSequence,
        phase: 'sheriffResult',
        phaseRevision: 4,
        deadlineAt: 11000,
      },
    });
    const stale = settleContext(result, 11000);
    await handleWerewolfEffect(settleEffectFor(state), stale.context);
    expect(stale.box.commands).toEqual([]);
    const next = settleContext(result, 11000);
    await handleWerewolfEffect(resultEffect, next.context);
    expect(next.box.current.status).toBe(GameStatus.Ended);
    expect(next.box.current.sheriffElectionResult).toEqual({ kind: 'elected', sheriffSeat: 0 });
  });

  it('resumes the timed sheriff result after durable object eviction', async () => {
    const stub = env.GAME_ROOM.get(env.GAME_ROOM.newUniqueId());
    const identity = {
      roomCode: '9301',
      roomId: stub.id.toString(),
      creationId: 'sheriff-result-test',
    };
    await env.DB.prepare(
      "INSERT OR IGNORE INTO users (id) VALUES ('host'), ('u1'), ('u2'), ('u3'), ('u4')",
    ).run();
    await initializeTestRoom(stub, {
      ...identity,
      gameType: 'werewolf',
      hostUserId: 'host',
      config: { templateRoles: ['wolf', 'wolf', 'seer', 'hunter', 'villager'] },
    });
    const initial = { ...sheriffVoteState(false), roomCode: identity.roomCode };
    await runInDurableObject(stub, async (_instance: GameRoomRuntime, state) => {
      state.storage.sql.exec(
        'UPDATE room_state SET game_state = ? WHERE id = 1',
        JSON.stringify(initial),
      );
    });
    const cast = await stub.dispatchUserCommand({
      ...identity,
      commandId: 'last-vote',
      actorUserId: 'u2',
      controlledSeat: null,
      command: sheriffCommand(initial, { type: 'werewolf.sheriff.vote', targetSeat: 0 }),
    });
    if (cast.kind !== 'decided' || cast.result.kind !== 'committed')
      throw new Error('Expected vote commit');
    await runInDurableObject(stub, async (instance: GameRoomRuntime, state) => {
      const row = state.storage.sql
        .exec<{ game_state: string }>('SELECT game_state FROM room_state WHERE id = 1')
        .one();
      const game = JSON.parse(row.game_state) as { sheriffElection: { deadline: number } };
      const deadline = Date.now() - 1000;
      game.sheriffElection.deadline = deadline;
      const effect = state.storage.sql
        .exec<{ payload_json: string }>(
          "SELECT payload_json FROM effect_outbox WHERE effect_type = 'werewolf.settle.due'",
        )
        .one();
      const payload = JSON.parse(effect.payload_json) as {
        payload: { deadlineAt: number; phase: string; gameSequence: number; phaseRevision: number };
      };
      payload.payload.deadlineAt = deadline;
      state.storage.sql.exec(
        'UPDATE room_state SET game_state = ? WHERE id = 1',
        JSON.stringify(game),
      );
      state.storage.sql.exec(
        "UPDATE effect_outbox SET available_at = ?, payload_json = ? WHERE effect_type = 'werewolf.settle.due'",
        deadline,
        JSON.stringify(payload),
      );
      expect(readArmedDeadline(werewolfWorkerModule.parseState(game))).toEqual({
        phase: payload.payload.phase,
        phaseRevision: payload.payload.phaseRevision,
        deadlineAt: payload.payload.deadlineAt,
      });
      expect(werewolfWorkerModule.parseState(game).isAudioPlaying).toBe(false);
      expect(werewolfWorkerModule.parseState(game).gameSequence).toBe(payload.payload.gameSequence);
      await instance.alarm();
      const remaining = state.storage.sql
        .exec<{ status: string; last_error: string | null }>(
          "SELECT status, last_error FROM effect_outbox WHERE effect_type = 'werewolf.settle.due'",
        )
        .toArray();
      if (remaining.some((item) => item.last_error !== null))
        throw new Error(`Settlement not delivered: ${JSON.stringify(remaining)}`);
    });
    const revealed = await stub.getSnapshot(identity);
    if (revealed === null) throw new Error('Expected snapshot');
    const result = werewolfWorkerModule.parseState(revealed.state);
    if (result.sheriffElection?.phase !== 'result')
      throw new Error(`Expected timed result: ${JSON.stringify(result.sheriffElection)}`);
    const deadline = result.sheriffElection.deadline;
    await evictDurableObject(stub);
    const reconnected = await stub.getSnapshot(identity);
    if (reconnected === null) throw new Error('Expected reconnected snapshot');
    expect(werewolfWorkerModule.parseState(reconnected.state).sheriffElection).toMatchObject({
      phase: 'result',
      deadline,
    });
    await runInDurableObject(stub, async (instance: GameRoomRuntime, state) => {
      const row = state.storage.sql
        .exec<{ game_state: string }>('SELECT game_state FROM room_state WHERE id = 1')
        .one();
      const game = JSON.parse(row.game_state) as { sheriffElection: { deadline: number } };
      const past = Date.now() - 1000;
      game.sheriffElection.deadline = past;
      const effect = state.storage.sql
        .exec<{ payload_json: string }>(
          "SELECT payload_json FROM effect_outbox WHERE effect_type = 'werewolf.settle.due'",
        )
        .one();
      const payload = JSON.parse(effect.payload_json) as { payload: { deadlineAt: number } };
      payload.payload.deadlineAt = past;
      state.storage.sql.exec(
        'UPDATE room_state SET game_state = ? WHERE id = 1',
        JSON.stringify(game),
      );
      state.storage.sql.exec(
        "UPDATE effect_outbox SET available_at = ?, payload_json = ? WHERE effect_type = 'werewolf.settle.due'",
        past,
        JSON.stringify(payload),
      );
      await instance.alarm();
    });
    const completed = await stub.getSnapshot(identity);
    if (completed === null) throw new Error('Expected completed snapshot');
    expect(werewolfWorkerModule.parseState(completed.state)).toMatchObject({
      status: GameStatus.Ended,
      sheriffElectionResult: { kind: 'elected', sheriffSeat: 0 },
    });
  });

  it('no-ops deliveries whose pinned arming no longer matches the room', async () => {
    const effects: WerewolfSettleDueEffect[] = [];
    const state = armedWolfVoteState((effect) => effects.push(effect));
    expect(effects).toHaveLength(1);
    const { retryDecisionId } = projectWerewolfStateForUser(state, state.hostUserId).display;
    if (!retryDecisionId) throw new Error('Expected an armed host retry');
    await checkSettleArming(
      state,
      effects[0],
      {
        gameSequence: state.gameSequence + 1,
        phase: 'seerCheck',
        phaseRevision: 99,
        deadlineAt: DEADLINE_AT + 1,
      },
      retryDecisionId,
    );
    // A deadline that was cleared (vote retracted) is stale too.
    const nightState = state.nightState;
    if (nightState === null) throw new Error('Expected the active night state');
    const cleared: GameState = {
      ...state,
      nightState: {
        ...nightState,
        slice: { ...nightState.slice, deadlineMs: null },
      },
    };
    const { context, box } = settleContext(cleared);
    await handleWerewolfEffect(settleEffectFor(state), context);
    expect(box.commands).toEqual([]);
  });

  it('treats a superseded settle rejection as delivered, other rejections as failures', async () => {
    const state = armedWolfVoteState();
    const effect = settleEffectFor(state);
    const base = settleContext(state).context;
    const rejectedWith = (reason: string) => ({
      ...base,
      dispatchInternal: (commandId: string) =>
        Promise.resolve({ kind: 'rejected' as const, commandId, reason }),
    });
    await expect(
      handleWerewolfEffect(effect, rejectedWith(REASON_PHASE_NOT_EXPIRABLE)),
    ).resolves.toBeUndefined();
    await expect(
      handleWerewolfEffect(effect, rejectedWith(REASON_DEADLINE_NOT_REACHED)),
    ).resolves.toBeUndefined();
    await expect(handleWerewolfEffect(effect, rejectedWith('not_host'))).rejects.toThrow(
      'was rejected: not_host',
    );
  });
});
