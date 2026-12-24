/** Undercover command-level scenarios use authoritative events, never mutate test state. */

import type { CommandContext } from '../../../platform/engine';
import { dispatchCommand } from '../../../platform/engine/__tests__/engineDriver';
import { canonicalJson } from '../../../platform/protocol/canonicalJson';
import { REASON_CONTROLLED_SEAT_NOT_BOT } from '../../../platform/protocol/reasons';
import { getBotSeats } from '../../../platform/room/seating';
import type { UndercoverCommand } from '../commands/types';
import { UNDERCOVER_REASONS } from '../domain/decision';
import type { UndercoverRole } from '../domain/rules';
import { getUndercoverWordCard } from '../domain/visibility';
import { undercoverEngine } from '../engine';
import { UNDERCOVER_STATE_CODEC } from '../state/codec';
import {
  getUndercoverParticipantUserIds,
  type UndercoverConfig,
  type UndercoverState,
} from '../state/types';

const config: UndercoverConfig = {
  numberOfPlayers: 8,
  hasBlank: true,
  includesAdultWords: false,
};

function user(
  userId = 'host',
  controlledSeat: number | null = null,
  commandId = 'start',
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat,
    commandId,
    randomSeed: 'undercover-test',
    nowMs: 1000,
  };
}

function system(): CommandContext {
  return {
    actor: { kind: 'system', effectId: 'word-selection' },
    controlledSeat: null,
    commandId: 'complete',
    randomSeed: 'undercover-test',
    nowMs: 1200,
  };
}

function dispatch(
  state: UndercoverState,
  command: UndercoverCommand,
  context = user(),
): UndercoverState {
  return dispatchCommand(undercoverEngine, state, command, context);
}

function createLobby(settings: UndercoverConfig = config): UndercoverState {
  let state = undercoverEngine.createInitialState(settings, {
    roomCode: '1234',
    hostUserId: 'host',
    nowMs: 0,
    commandId: 'create',
  });
  state = dispatch(state, { type: 'room.seat.take', seat: 0, profile: { displayName: 'Host' } });
  return state;
}

function prepare(humanCount = 1): UndercoverState {
  let state = createLobby();
  for (let seat = 1; seat < humanCount; seat += 1) {
    state = dispatch(
      state,
      { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
      user(`u${seat}`),
    );
  }
  if (humanCount < config.numberOfPlayers) state = dispatch(state, { type: 'room.seat.fillBots' });
  return dispatch(state, { type: 'undercover.roles.assign', shouldAllowRepeated: false });
}

function complete(state: UndercoverState): UndercoverState {
  if (state.phase !== 'preparing') throw new Error('Expected preparation');
  return dispatch(
    state,
    {
      type: 'undercover.round.complete',
      roundId: state.pendingRound.roundId,
      wordPair: { id: 'pair-1', wordA: 'Milk', wordB: 'Soy milk' },
    },
    system(),
  );
}

function ongoing(humanCount = 1): UndercoverState {
  let state = complete(prepare(humanCount));
  if (state.round === null) throw new Error('Expected round');
  const roundId = state.round.roundId;
  for (let seat = 0; seat < config.numberOfPlayers; seat += 1) {
    state = dispatch(
      state,
      { type: 'undercover.role.viewed', roundId },
      seat > 0 && seat < humanCount ? user(`u${seat}`) : user('host', seat === 0 ? null : seat),
    );
  }
  return dispatch(state, { type: 'undercover.game.begin', roundId });
}

function reveal(state: UndercoverState, role: UndercoverRole, context = user()): UndercoverState {
  if (state.round === null) throw new Error('Expected round');
  const revealed = state.round.revelations.map((revelation) => revelation.seat);
  const seat = state.round.roles.findIndex(
    (assigned, index) => assigned === role && !revealed.includes(index),
  );
  if (seat < 0) throw new Error(`Missing live ${role}`);
  return dispatch(
    state,
    {
      type: 'undercover.round.reveal',
      revelationIndex: state.round.revelations.length,
      roundId: state.round.roundId,
      seat,
    },
    context,
  );
}

describe('Undercover authoritative engine', () => {
  it('resets each round atomically while rejecting stale, unauthorized and changed completion requests', () => {
    const preparing = prepare();
    if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
    const active = ongoing();
    if (active.round === null) throw new Error('Expected active round');
    const ended = reveal(reveal(reveal(active, 'blank'), 'undercover'), 'undercover');
    const failed = dispatch(
      preparing,
      {
        type: 'undercover.round.failPreparation',
        roundId: preparing.pendingRound.roundId,
        failureCode: 'selectionFailed',
      },
      system(),
    );
    const states = [preparing, failed, complete(preparing), active, ended];
    for (const state of states) {
      if (state.phase === 'lobby') throw new Error('Expected round');
      const roundId =
        state.phase === 'preparing' || state.phase === 'preparationFailed'
          ? state.pendingRound.roundId
          : state.round.roundId;
      const command = {
        type: 'undercover.game.restart',
        roundId,
        wasEnded: state.phase === 'ended',
      } as const;
      expect(undercoverEngine.decide(state, command, user('visitor')).kind).toBe('reject');
      expect(undercoverEngine.decide(state, command, user('host', 1)).kind).toBe('reject');
      expect(undercoverEngine.decide(state, { ...command, roundId: 'stale' }, user()).kind).toBe(
        'reject',
      );
      expect(
        undercoverEngine.decide(state, { ...command, wasEnded: !command.wasEnded }, user()).kind,
      ).toBe('reject');
      const decision = undercoverEngine.decide(state, command, user());
      if (decision.kind === 'reject') throw new Error(decision.reason);
      expect(decision.effects).toEqual([]);
      const lobby = dispatch(state, command);
      expect(lobby).toMatchObject({
        phase: 'lobby',
        round: null,
        config: state.config,
        roster: state.roster,
        usedWordPairIds: state.usedWordPairIds,
      });
      expect(undercoverEngine.decide(lobby, command, user()).kind).toBe('reject');
      expect(
        undercoverEngine.decide(
          lobby,
          {
            type: 'undercover.round.complete',
            roundId,
            wordPair: { id: 'late', wordA: 'Milk', wordB: 'Tea' },
          },
          system(),
        ).kind,
      ).toBe('reject');
    }
  });

  it('allows repeated words only for the current exhausted selection', () => {
    const preparing = prepare();
    if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
    const roundId = preparing.pendingRound.roundId;
    const failed = dispatch(
      preparing,
      { type: 'undercover.round.failPreparation', roundId, failureCode: 'inventoryExhausted' },
      system(),
    );
    const command = { type: 'undercover.round.allowRepeated', roundId } as const;
    expect(undercoverEngine.decide(failed, command, user('visitor')).kind).toBe('reject');
    expect(undercoverEngine.decide(failed, { ...command, roundId: 'stale' }, user()).kind).toBe(
      'reject',
    );
    const decision = undercoverEngine.decide(failed, command, user('host', null, 'repeat'));
    if (decision.kind === 'reject') throw new Error(decision.reason);
    expect(decision.effects).toEqual([
      {
        type: 'undercover.word.select',
        payload: {
          roundId: 'undercover-round:repeat',
          avoidWordPairIds: failed.usedWordPairIds,
          shouldAllowRepeated: true,
        },
      },
    ]);
    const next = dispatch(failed, command, user('host', null, 'repeat'));
    expect(next).toMatchObject({
      phase: 'preparing',
      roster: failed.roster,
      config: failed.config,
      pendingRound: { roundId: 'undercover-round:repeat', shouldAllowRepeated: true },
    });
    expect(undercoverEngine.decide(next, command, user()).kind).toBe('reject');
    expect(
      undercoverEngine.decide(
        next,
        {
          type: 'undercover.round.complete',
          roundId,
          wordPair: { id: 'late', wordA: 'Milk', wordB: 'Tea' },
        },
        system(),
      ).kind,
    ).toBe('reject');
    const otherFailure = dispatch(
      preparing,
      { type: 'undercover.round.failPreparation', roundId, failureCode: 'selectionFailed' },
      system(),
    );
    expect(undercoverEngine.decide(otherFailure, command, user()).kind).toBe('reject');
  });

  it('persists a valid speaking start seat across confirmations and snapshot decoding', () => {
    const reading = complete(prepare());
    if (reading.round === null) throw new Error('Expected round');
    expect(reading.round).toHaveProperty('speakingStartSeat', expect.any(Number));
    expect(Array.from({ length: config.numberOfPlayers }, (_, index) => index)).toContain(
      reading.round.speakingStartSeat,
    );
    const confirmed = dispatch(reading, {
      type: 'undercover.role.viewed',
      roundId: reading.round.roundId,
    });
    expect(confirmed.round).toEqual({ ...reading.round, confirmedSeats: [0] });
    expect(UNDERCOVER_STATE_CODEC.parse(JSON.parse(JSON.stringify(confirmed)))).toEqual(confirmed);
  });

  it('strictly round-trips all phase variants without resetting the game', () => {
    const preparing = prepare();
    if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
    const active = ongoing();
    if (active.round === null) throw new Error('Expected round');
    const states = [
      createLobby(),
      preparing,
      complete(preparing),
      active,
      dispatch(
        preparing,
        {
          type: 'undercover.round.failPreparation',
          roundId: preparing.pendingRound.roundId,
          failureCode: 'selectionFailed',
        },
        system(),
      ),
      reveal(reveal(reveal(active, 'blank'), 'undercover'), 'undercover'),
    ];
    for (const state of states) {
      const stored = JSON.stringify(state);
      const parsed = UNDERCOVER_STATE_CODEC.parse(JSON.parse(stored));
      expect(parsed).toEqual(state);
      const restored = undercoverEngine.normalize(parsed);
      expect(canonicalJson(restored)).toBe(canonicalJson(state));
      // Preparing writes pendingRound before round; only eventless commits need byte equality.
      if (restored.phase === 'preparing' || restored.phase === 'preparationFailed') {
        const roundId = restored.pendingRound.roundId;
        expect(
          undercoverEngine.decide(restored, { type: 'undercover.role.viewed', roundId }, user())
            .kind,
        ).toBe('reject');
        expect(
          undercoverEngine.decide(
            restored,
            { type: 'room.profile.update', profile: { displayName: 'Host' } },
            user(),
          ),
        ).toMatchObject({ kind: 'commit', broadcast: 'state' });
      } else if (restored.round !== null && restored.round.confirmedSeats.includes(0)) {
        const late = undercoverEngine.decide(
          restored,
          { type: 'undercover.role.viewed', roundId: restored.round.roundId },
          user(),
        );
        expect(late).toMatchObject({ kind: 'commit', events: [], effects: [], broadcast: 'none' });
        expect(JSON.stringify(undercoverEngine.normalize(restored))).toBe(stored);
      }
      expect(() => UNDERCOVER_STATE_CODEC.parse({ ...state, unexpected: true })).toThrow();
    }
  });

  it('rejects persisted state that still carries a word category', () => {
    const active = ongoing();
    const { round } = active;
    if (round === null) throw new Error('Expected round');
    expect(() =>
      UNDERCOVER_STATE_CODEC.parse({
        ...active,
        round: { ...round, wordPair: { ...round.wordPair, category: 'food' } },
      }),
    ).toThrow();
    expect(() =>
      UNDERCOVER_STATE_CODEC.parse({ ...active, config: { ...active.config, category: 'all' } }),
    ).toThrow();
  });

  it('limits cards to the real player or host-controlled robot and hides affiliation', () => {
    const state = ongoing();
    expect(getUndercoverWordCard(state, 'visitor', null)).toBeNull();
    expect(getUndercoverWordCard(state, 'visitor', 1)).toBeNull();
    expect(getUndercoverWordCard(state, 'host', 0)).toBeNull();
    for (const seat of getBotSeats(state.roster)) {
      const card = getUndercoverWordCard(state, 'host', seat);
      expect(card).not.toBeNull();
      expect(card).not.toHaveProperty('role');
      expect(card).not.toHaveProperty('category');
    }
    if (state.round === null) throw new Error('Expected round');
  });
  it('lets one host confirm all robot seats without changing host identity', () => {
    const state = ongoing();
    expect(state.phase).toBe('ongoing');
    expect(state.round?.confirmedSeats).toHaveLength(8);
    expect(getBotSeats(state.roster)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(state.usedWordPairIds).toEqual(['pair-1']);
    expect(reveal(state, 'civilian', user('host')).round?.revelations).toHaveLength(1);
  });

  it('keeps blank victory ahead of parity and publishes one final elimination', () => {
    let state = ongoing();
    for (let count = 0; count < 5; count += 1) state = reveal(state, 'civilian');
    expect(state.phase).toBe('ongoing');
    state = reveal(state, 'undercover');
    expect(state).toMatchObject({ phase: 'ended', winner: 'blank' });
    expect(state.round?.revelations).toHaveLength(6);
  });

  it('ends with civilian victory when all enemies are revealed', () => {
    const state = reveal(reveal(reveal(ongoing(), 'blank'), 'undercover'), 'undercover');
    expect(state).toMatchObject({ phase: 'ended', winner: 'civilian' });
  });

  it.each<readonly [UndercoverRole, readonly UndercoverRole[]]>([
    ['civilian', ['blank', 'undercover', 'undercover']],
    ['undercover', ['blank', 'civilian', 'civilian', 'civilian']],
    ['blank', ['civilian', 'civilian', 'civilian', 'civilian', 'civilian', 'undercover']],
  ])('emits one human-only completion reward for %s victory', (winner, roles) => {
    const users = ['host', 'u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7'];
    let state = ongoing(users.length);
    for (const [index, role] of roles.entries()) {
      if (state.phase !== 'ongoing') throw new Error('Expected ongoing round');
      const round = state.round;
      const seat = round.roles.findIndex(
        (assigned, seatIndex) =>
          assigned === role &&
          !round.revelations.some((revelation) => revelation.seat === seatIndex),
      );
      const command: UndercoverCommand = {
        type: 'undercover.round.reveal',
        revelationIndex: state.round.revelations.length,
        roundId: state.round.roundId,
        seat,
      };
      const decision = undercoverEngine.decide(state, command, user());
      if (decision.kind === 'reject') throw new Error(decision.reason);
      expect(decision.effects).toEqual(
        index === roles.length - 1
          ? [
              {
                type: 'undercover.game.completed',
                payload: {
                  roundId: state.round.roundId,
                  completedAt: 1000,
                  completionVersion: 2,
                  participantUserIds: users,
                  history: {
                    practice: false,
                    players: users.map((userId, seat) => ({
                      userId,
                      seat,
                      role: round.roles[seat],
                      team: round.roles[seat],
                      outcome: round.roles[seat] === winner ? 'win' : 'loss',
                      score: null,
                      details: null,
                    })),
                  },
                  stats: users.map((userId, seat) => ({
                    userId,
                    role: state.round?.roles[seat],
                    won: state.round?.roles[seat] === winner,
                  })),
                },
              },
            ]
          : [],
      );
      state = dispatch(state, command);
    }
    expect(state).toMatchObject({ phase: 'ended', winner });
  });

  it('requires a fresh confirmation for another target in the same round', () => {
    const first = reveal(ongoing(8), 'blank');
    if (first.phase !== 'ongoing') throw new Error('Expected an active round');
    const stale = {
      type: 'undercover.round.reveal',
      roundId: first.round.roundId,
      revelationIndex: first.round.revelations.length,
      seat: first.round.roles.lastIndexOf('undercover'),
    } as const;
    const next = reveal(first, 'undercover');
    expect(undercoverEngine.decide(next, stale, user())).toEqual({
      kind: 'reject',
      reason: UNDERCOVER_REASONS.round,
    });
    const result = undercoverEngine.decide(next, { ...stale, revelationIndex: 2 }, user());
    expect(result).toMatchObject({
      kind: 'commit',
      effects: [{ type: 'undercover.game.completed' }],
    });
  });

  it('does not emit completion with bots even when four humans participate', () => {
    let state = ongoing(4);
    state = reveal(reveal(state, 'blank'), 'undercover');
    if (state.round === null) throw new Error('Expected round');
    const seat = state.round.roles.findIndex(
      (role, seat) =>
        role === 'undercover' && !state.round?.revelations.some((item) => item.seat === seat),
    );
    const decision = undercoverEngine.decide(
      state,
      {
        type: 'undercover.round.reveal',
        revelationIndex: state.round.revelations.length,
        roundId: state.round.roundId,
        seat,
      },
      user(),
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    expect(decision.effects).toEqual([]);
    expect(
      dispatch(state, {
        type: 'undercover.round.reveal',
        revelationIndex: state.round.revelations.length,
        roundId: state.round.roundId,
        seat,
      }).phase,
    ).toBe('ended');
  });

  it('does not reward an in-progress round when restarting', () => {
    const state = ongoing();
    if (state.phase !== 'ongoing') throw new Error('Expected ongoing round');
    const decision = undercoverEngine.decide(
      state,
      { type: 'undercover.game.restart', roundId: state.round.roundId, wasEnded: false },
      user(),
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    expect(decision.effects).toEqual([]);
  });

  it('ends with undercover victory at parity after blank elimination', () => {
    let state = reveal(ongoing(), 'blank');
    for (let count = 0; count < 3; count += 1) state = reveal(state, 'civilian');
    expect(state).toMatchObject({ phase: 'ended', winner: 'undercover' });
  });

  it('lists the human seats as word participants, in seat order and without bots', () => {
    let state = createLobby();
    state = dispatch(
      state,
      { type: 'room.seat.take', seat: 3, profile: { displayName: 'Guest' } },
      user('guest'),
    );
    expect(getUndercoverParticipantUserIds(state)).toEqual(['host', 'guest']);
    state = dispatch(state, { type: 'room.seat.fillBots' });
    expect(getUndercoverParticipantUserIds(state)).toEqual(['host', 'guest']);
  });

  it('allows seated and unseated hosts to fill bots but rejects other users', () => {
    const state = createLobby();
    expect(getBotSeats(dispatch(state, { type: 'room.seat.fillBots' }).roster)).toEqual([
      1, 2, 3, 4, 5, 6, 7,
    ]);
    const unseated = dispatch(state, { type: 'room.seat.leave' });
    expect(getBotSeats(dispatch(unseated, { type: 'room.seat.fillBots' }).roster)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(undercoverEngine.decide(state, { type: 'room.seat.fillBots' }, user('guest')).kind).toBe(
      'reject',
    );
  });

  it('does not replace a human or allow control of a human seat', () => {
    let state = dispatch(
      createLobby(),
      { type: 'room.seat.take', seat: 1, profile: { displayName: 'Guest' } },
      user('guest'),
    );
    state = dispatch(state, { type: 'room.seat.fillBots' });
    expect(getBotSeats(state.roster)).not.toContain(1);
    state = complete(
      dispatch(state, { type: 'undercover.roles.assign', shouldAllowRepeated: false }),
    );
    if (state.round === null) throw new Error('Expected round');
    const command: UndercoverCommand = {
      type: 'undercover.role.viewed',
      roundId: state.round.roundId,
    };
    expect(undercoverEngine.decide(state, command, user('host', 1))).toEqual({
      kind: 'reject',
      reason: REASON_CONTROLLED_SEAT_NOT_BOT,
    });
    expect(undercoverEngine.decide(state, command, user('guest', 2)).kind).toBe('reject');
    expect(dispatch(state, command, user('guest')).round?.confirmedSeats).toEqual([1]);
  });

  it('atomically confirms only unconfirmed bots and leaves human confirmation to the player', () => {
    let state = complete(prepare());
    if (state.round === null) throw new Error('Expected round');
    const command = {
      type: 'undercover.bots.markAllBotsViewed',
      roundId: state.round.roundId,
    } as const;
    expect(undercoverEngine.decide(state, command, user('guest')).kind).toBe('reject');
    expect(undercoverEngine.decide(state, { ...command, roundId: 'stale' }, user()).kind).toBe(
      'reject',
    );
    state = dispatch(
      state,
      { type: 'undercover.role.viewed', roundId: command.roundId },
      user('host', 1),
    );
    state = dispatch(state, command);
    expect(state.phase).toBe('viewing');
    expect(state.round?.confirmedSeats).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(dispatch(state, command)).toEqual(state);
    state = dispatch(state, { type: 'undercover.role.viewed', roundId: command.roundId });
    expect(state.phase).toBe('viewing');
    state = dispatch(state, { type: 'undercover.game.begin', roundId: command.roundId });
    expect(state.phase).toBe('ongoing');
    expect(undercoverEngine.decide(state, command, user()).kind).toBe('reject');
  });

  it('rejects marking bots when the room has no bot seats (werewolf parity)', () => {
    let state = createLobby();
    for (let seat = 1; seat < 8; seat += 1) {
      state = dispatch(
        state,
        { type: 'room.seat.take', seat, profile: { displayName: `P${seat}` } },
        user(`p${seat}`),
      );
    }
    state = complete(
      dispatch(state, { type: 'undercover.roles.assign', shouldAllowRepeated: false }),
    );
    if (state.round === null) throw new Error('Expected round');
    expect(
      undercoverEngine.decide(
        state,
        { type: 'undercover.bots.markAllBotsViewed', roundId: state.round.roundId },
        user(),
      ),
    ).toEqual({ kind: 'reject', reason: UNDERCOVER_REASONS.noBots });
  });

  it('starts an all-bot game when an unseated host confirms the bots', () => {
    let state = dispatch(createLobby(), { type: 'room.seat.leave' });
    state = dispatch(state, { type: 'room.seat.fillBots' });
    state = complete(
      dispatch(state, { type: 'undercover.roles.assign', shouldAllowRepeated: false }),
    );
    if (state.round === null) throw new Error('Expected round');
    state = dispatch(state, {
      type: 'undercover.bots.markAllBotsViewed',
      roundId: state.round.roundId,
    });
    expect(state.phase).toBe('viewing');
    expect(state.round?.confirmedSeats).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    if (state.round === null) throw new Error('Expected round');
    state = dispatch(state, { type: 'undercover.game.begin', roundId: state.round.roundId });
    expect(state.phase).toBe('ongoing');
  });

  it('keeps repeated confirmations idempotent and requires everyone to confirm', () => {
    let state = complete(prepare());
    if (state.round === null) throw new Error('Expected round');
    const command: UndercoverCommand = {
      type: 'undercover.role.viewed',
      roundId: state.round.roundId,
    };
    state = dispatch(state, command);
    const stored = JSON.stringify(state);
    state = undercoverEngine.normalize(UNDERCOVER_STATE_CODEC.parse(JSON.parse(stored)));
    expect(undercoverEngine.decide(state, command, user('host', null, 'duplicate'))).toMatchObject({
      kind: 'commit',
      events: [],
      effects: [],
      broadcast: 'none',
    });
    expect(JSON.stringify(undercoverEngine.normalize(state))).toBe(stored);
    expect(dispatch(state, command)).toEqual(state);
    expect(state.phase).toBe('viewing');
    expect(
      undercoverEngine.decide(
        state,
        {
          type: 'undercover.round.reveal',
          revelationIndex: 0,
          roundId: state.round!.roundId,
          seat: 1,
        },
        user(),
      ).kind,
    ).toBe('reject');
  });

  it('rejects non-host reveal, repeated reveal, and all post-victory reveals', () => {
    let state = ongoing();
    if (state.round === null) throw new Error('Expected round');
    const command: UndercoverCommand = {
      type: 'undercover.round.reveal',
      revelationIndex: state.round.revelations.length,
      roundId: state.round.roundId,
      seat: 0,
    };
    expect(undercoverEngine.decide(state, command, user('guest')).kind).toBe('reject');
    state = dispatch(state, command);
    expect(undercoverEngine.decide(state, { ...command, revelationIndex: 1 }, user())).toEqual({
      kind: 'reject',
      reason: UNDERCOVER_REASONS.alreadyRevealed,
    });
    const ended = reveal(reveal(reveal(ongoing(), 'blank'), 'undercover'), 'undercover');
    expect(undercoverEngine.decide(ended, command, user()).kind).toBe('reject');
  });

  it('preserves the preparation identity and explicit repeat authorization on retry', () => {
    const initial = prepare();
    if (initial.phase !== 'preparing') throw new Error('Expected preparation');
    const failed = dispatch(
      initial,
      {
        type: 'undercover.round.failPreparation',
        roundId: initial.pendingRound.roundId,
        failureCode: 'selectionFailed',
      },
      system(),
    );
    const decision = undercoverEngine.decide(
      failed,
      { type: 'undercover.round.retry', roundId: initial.pendingRound.roundId },
      user(),
    );
    if (decision.kind !== 'commit') throw new Error(decision.reason);
    expect(decision.effects).toEqual([
      {
        type: 'undercover.word.select',
        payload: {
          roundId: initial.pendingRound.roundId,
          avoidWordPairIds: [],
          shouldAllowRepeated: false,
        },
      },
    ]);
    const retried = dispatch(failed, {
      type: 'undercover.round.retry',
      roundId: initial.pendingRound.roundId,
    });
    expect(retried).toEqual(initial);
  });

  it('rejects stale system responses and user-authored word selection', () => {
    const state = prepare();
    const command: UndercoverCommand = {
      type: 'undercover.round.complete',
      roundId: 'stale',
      wordPair: { id: 'pair-1', wordA: 'Milk', wordB: 'Soy milk' },
    };
    expect(undercoverEngine.decide(state, command, system())).toEqual({
      kind: 'reject',
      reason: UNDERCOVER_REASONS.round,
    });
    expect(undercoverEngine.decide(state, command, user()).kind).toBe('reject');
  });

  it('freezes the roster and configuration during a round', () => {
    const state = ongoing();
    const commands: UndercoverCommand[] = [
      { type: 'room.seat.leave' },
      { type: 'room.seat.clear' },
      { type: 'room.seat.fillBots' },
      { type: 'room.seat.kick', seat: 1 },
      { type: 'undercover.config.update', config: { ...config, hasBlank: !config.hasBlank } },
    ];
    for (const command of commands)
      expect(undercoverEngine.decide(state, command, user()).kind).toBe('reject');
  });

  it('resets phase-owned data but keeps seats, config and used pairs', () => {
    const initial = ongoing();
    if (initial.round === null) throw new Error('Expected round');
    const roundId = initial.round.roundId;
    const lobby = dispatch(initial, { type: 'undercover.game.restart', roundId, wasEnded: false });
    expect(lobby).toMatchObject({
      phase: 'lobby',
      round: null,
      roster: initial.roster,
      config,
      usedWordPairIds: ['pair-1'],
    });
    expect(lobby).not.toHaveProperty('winner');
    expect(lobby).not.toHaveProperty('pendingRound');
    const restarted = dispatch(
      lobby,
      { type: 'undercover.roles.assign', shouldAllowRepeated: false },
      user('host', null, 'next-round'),
    );
    expect(
      undercoverEngine.decide(
        restarted,
        { type: 'undercover.game.restart', roundId, wasEnded: false },
        user(),
      ),
    ).toEqual({ kind: 'reject', reason: UNDERCOVER_REASONS.round });
  });
});
