import type { CommandContext, CreateGameContext, Decision } from '../../../platform/engine';
import {
  applyDecision as applyEngineDecision,
  dispatchCommand,
} from '../../../platform/engine/__tests__/engineDriver';
import { canonicalJson } from '../../../platform/protocol/canonicalJson';
import {
  REASON_CONTROLLED_SEAT_NOT_ALLOWED,
  REASON_GAME_IN_PROGRESS,
  REASON_NOT_HOST,
  REASON_NOT_SEATED,
  REASON_SYSTEM_ACTOR_REQUIRED,
} from '../../../platform/protocol/reasons';
import { getBotSeats, isBotOccupant, isBotSeat } from '../../../platform/room/seating';
import { GAME_ENGINE_CATALOG } from '../../catalog';
import type { FibCommand } from '../commands/types';
import type { FibEvent } from '../domain/events';
import {
  REASON_FIB_NO_BOT_SEATS,
  REASON_FIB_OCCUPIED_SEAT_OUT_OF_RANGE,
  REASON_FIB_PLAYER_COUNT_INVALID,
  REASON_FIB_PREPARATION_STAGE_INVALID,
  REASON_FIB_ROUND_ALREADY_ONGOING,
  REASON_FIB_ROUND_MISMATCH,
  REASON_FIB_ROUND_NOT_FULL,
  REASON_FIB_ROUND_NOT_ONGOING,
  REASON_FIB_ROUND_SEAT_ALREADY_GUESSED,
  REASON_FIB_WORD_REUSED,
} from '../domain/reasons';
import { getFibRoundView, getFibUserSeat } from '../domain/visibility';
import type { FibEffect } from '../effects/types';
import { decideFibCommand, fibEngine, getFibLifecycle } from '../engine';
import { fibkingCompletionPayloadSchema } from '../publicStats';
import { FIB_STATE_CODEC } from '../state/codec';
import {
  FIB_MAX_PLAYERS,
  FIB_PREPARATION_STAGES,
  type FibHumanSeat,
  type FibState,
  type FibWordDefinition,
  getFibOccupiedSeatCount,
  getFibRole,
} from '../state/types';

const CREATE_CONTEXT: CreateGameContext = {
  roomCode: '4321',
  hostUserId: 'host',
  nowMs: 1_000,
  commandId: 'create-1',
};

function userContext(
  userId: string,
  options: {
    readonly commandId?: string;
    readonly controlledSeat?: number | null;
    readonly randomSeed?: string;
  } = {},
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat: options.controlledSeat ?? null,
    nowMs: 2_000,
    commandId: options.commandId ?? 'command-1',
    randomSeed: options.randomSeed ?? 'seed-1',
  };
}

function systemContext(randomSeed = 'effect-seed-1'): CommandContext {
  return {
    actor: { kind: 'system', effectId: 'effect-1' },
    controlledSeat: null,
    nowMs: 2_100,
    commandId: 'effect-command-1',
    randomSeed,
  };
}

function createLobby(numberOfPlayers = 4): FibState {
  return fibEngine.createInitialState(
    { numberOfPlayers, includesAdultWords: false },
    CREATE_CONTEXT,
  );
}

function applyDecision(state: FibState, decision: Decision<FibEvent, FibEffect>): FibState {
  return applyEngineDecision(fibEngine, state, decision);
}

function dispatch(state: FibState, command: FibCommand, context: CommandContext): FibState {
  return dispatchCommand(fibEngine, state, command, context);
}

/** Test helper: the human occupant at a seat, failing loudly otherwise. */
function humanAt(state: FibState, seat: number): FibHumanSeat {
  const occupant = state.roster[seat];
  if (occupant == null || isBotOccupant(occupant)) {
    throw new Error(`Expected a human at seat ${seat}`);
  }
  return occupant;
}

function takeSeat(state: FibState, seat: number, userId: string, displayName = userId): FibState {
  return dispatch(
    state,
    {
      type: 'room.seat.take',
      seat,
      profile: { displayName },
    },
    userContext(userId),
  );
}

function createFullLobby(humanCount = 1): FibState {
  let state = takeSeat(createLobby(), 0, 'host', '房主');
  for (let seat = 1; seat < humanCount; seat += 1) state = takeSeat(state, seat, `u${seat}`);
  return dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
}

function startPreparing(state: FibState, commandId = 'round-command-1'): FibState {
  return dispatch(state, { type: 'fibking.roles.assign' }, userContext('host', { commandId }));
}

it('rejects marking bots when the room has no bot seats (werewolf parity)', () => {
  let state = createLobby();
  state = takeSeat(state, 0, 'host', '房主');
  state = takeSeat(state, 1, 'alice');
  state = takeSeat(state, 2, 'bob');
  state = takeSeat(state, 3, 'carol');
  const viewing = completeRound(startPreparing(state), '云朵', '悬浮在空中的水滴或冰晶集合');
  expect(viewing.phase).toBe('viewing');
  expect(
    decideFibCommand(viewing, { type: 'fibking.bots.markAllBotsViewed' }, userContext('host')),
  ).toEqual({ kind: 'reject', reason: REASON_FIB_NO_BOT_SEATS });
});

function confirmAllRoleViews(state: FibState): FibState {
  if (state.phase !== 'viewing') throw new Error('Expected viewing state');
  // The host confirms their own view, then marks the bot seats
  // through the scaffold action (the engine never auto-marks);
  // play itself opens only on the host's begin command.
  let marked: FibState = state;
  for (const occupant of Object.values(state.roster)) {
    if (occupant != null && !isBotOccupant(occupant)) {
      marked = dispatch(
        marked,
        { type: 'fibking.role.viewed', roundId: state.round.roundId },
        userContext(occupant.userId),
      );
    }
  }
  if (getBotSeats(state.roster).length > 0) {
    marked = dispatch(marked, { type: 'fibking.bots.markAllBotsViewed' }, userContext('host'));
  }
  return dispatch(
    marked,
    { type: 'fibking.game.begin', roundId: marked.round!.roundId },
    userContext('host'),
  );
}

it('emits a completion reward roster only on the first host reveal', () => {
  const state = confirmAllRoleViews(
    completeRound(startPreparing(createFullLobby(4)), '云朵', '悬浮在空中的水滴或冰晶集合'),
  );
  const decision = decideFibCommand(
    state,
    { type: 'fibking.round.reveal', roundId: state.round!.roundId },
    userContext('host'),
  );
  expect(decision.kind).toBe('commit');
  if (decision.kind !== 'commit') throw new Error(decision.reason);
  const players = ['host', 'u1', 'u2', 'u3'].map((userId, seat) => ({
    userId,
    seat,
    role: null,
    team: null,
    score: null,
    outcome: null,
    details: {
      guesserRounds: state.round?.roles.guesserSeat === seat ? 1 : 0,
      honestRounds: state.round?.roles.honestSeat === seat ? 1 : 0,
      fibberRounds:
        state.round?.roles.guesserSeat !== seat && state.round?.roles.honestSeat !== seat ? 1 : 0,
      honestFoundRounds: 0,
      honestRevealedRounds: 0,
      fibberRevealedCount: 0,
    },
  }));
  expect(decision.effects).toEqual([
    {
      type: 'fibking.game.completed',
      payload: {
        roundId: state.round!.roundId,
        completedAt: 2000,
        completionVersion: 2,
        participantUserIds: ['host', 'u1', 'u2', 'u3'],
        history: { practice: false, players },
        stats: players.map(({ userId, details }) => ({ userId, gamesPlayed: 1, ...details })),
      },
    },
  ]);
  const ended = applyDecision(state, decision);
  expect(
    decideFibCommand(
      ended,
      { type: 'fibking.round.reveal', roundId: ended.round!.roundId },
      userContext('host'),
    ).kind,
  ).toBe('reject');
});

it('does not emit completion for three humans', () => {
  const state = confirmAllRoleViews(
    completeRound(startPreparing(createFullLobby(3)), '云朵', '悬浮在空中的水滴或冰晶集合'),
  );
  const decision = decideFibCommand(
    state,
    { type: 'fibking.round.reveal', roundId: state.round!.roundId },
    userContext('host'),
  );
  if (decision.kind === 'reject') throw new Error(decision.reason);
  expect(decision.effects).toEqual([]);
  expect(applyDecision(state, decision).phase).toBe('ended');
});

describe('FibKing host guess flow', () => {
  it('rejects first arrivals from the previous deal before any reveal or settlement', () => {
    let lobby = createLobby();
    for (const [seat, userId] of ['host', 'alice', 'bob', 'carol'].entries()) {
      lobby = takeSeat(lobby, seat, userId);
    }
    const first = confirmAllRoleViews(
      completeRound(startPreparing(lobby), '云朵', '悬浮在空中的水滴或冰晶集合'),
    );
    const roundId = first.round!.roundId;
    const ended = dispatch(first, { type: 'fibking.round.reveal', roundId }, userContext('host'));
    const reset = dispatch(
      ended,
      { type: 'fibking.game.restart', roundId, wasEnded: true },
      userContext('host'),
    );
    const viewing = completeRound(
      startPreparing(reset, 'second'),
      '灯塔',
      '建在岸边用于指引船只航行方向的高塔。',
    );
    const stale = { kind: 'reject', reason: REASON_FIB_ROUND_MISMATCH };
    expect(
      decideFibCommand(viewing, { type: 'fibking.game.begin', roundId }, userContext('host')),
    ).toEqual(stale);
    const current = confirmAllRoleViews(viewing);
    expect(
      decideFibCommand(current, { type: 'fibking.round.reveal', roundId }, userContext('host')),
    ).toEqual(stale);
    for (const seat of [0, 1, 2, 3]) {
      expect(
        decideFibCommand(
          current,
          { type: 'fibking.round.guess', guessIndex: 0, seat, roundId },
          userContext('host'),
        ),
      ).toEqual(stale);
    }
    const guess = {
      type: 'fibking.round.guess',
      guessIndex: 0,
      roundId: current.round!.roundId,
    } as const;
    const missed = dispatch(current, { ...guess, seat: fibberSeat(current) }, userContext('host'));
    expect(missed.phase).toBe('ongoing');
    const found = { ...guess, seat: current.round!.roles.honestSeat };
    expect(decideFibCommand(missed, found, userContext('host'))).toEqual(stale);
    const result = decideFibCommand(missed, { ...found, guessIndex: 1 }, userContext('host'));
    if (result.kind !== 'commit') throw new Error(result.reason);
    expect(result.events.map((event) => event.type)).toEqual([
      'fibking.round.guessed',
      'fibking.round.ended',
    ]);
    expect(result.effects.map((effect) => effect.type)).toEqual(['fibking.game.completed']);
    expect(decideFibCommand(applyDecision(missed, result), found, userContext('host')).kind).toBe(
      'reject',
    );
  });

  function dealtOngoing(humanCount = 1): FibState {
    return confirmAllRoleViews(
      completeRound(
        startPreparing(createFullLobby(humanCount)),
        '云朵',
        '悬浮在空中的水滴或冰晶集合',
      ),
    );
  }

  function fibberSeat(state: FibState): number {
    if (state.round === null) throw new Error('Expected an active round');
    const { guesserSeat, honestSeat } = state.round.roles;
    for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
      if (seat !== guesserSeat && seat !== honestSeat) return seat;
    }
    throw new Error('Expected a fibber seat');
  }

  it('rejects guesses from non-hosts, outside ongoing, and on empty seats', () => {
    const ongoing = dealtOngoing();
    if (ongoing.round === null) throw new Error('Expected an active round');
    const seat = fibberSeat(ongoing);
    expect(
      decideFibCommand(
        ongoing,
        { type: 'fibking.round.guess', guessIndex: 0, roundId: ongoing.round.roundId, seat },
        userContext('alice'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
    expect(
      decideFibCommand(
        ongoing,
        { type: 'fibking.round.guess', guessIndex: 0, roundId: ongoing.round.roundId, seat: 99 },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_NOT_SEATED });

    const viewing = completeRound(
      startPreparing(createFullLobby()),
      '云朵',
      '悬浮在空中的水滴或冰晶集合',
    );
    expect(
      decideFibCommand(
        viewing,
        { type: 'fibking.round.guess', guessIndex: 0, roundId: viewing.round!.roundId, seat },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_NOT_ONGOING });
  });

  it('records a missed guess publicly and leaves the round running', () => {
    const ongoing = dealtOngoing();
    const seat = fibberSeat(ongoing);
    const decision = decideFibCommand(
      ongoing,
      { type: 'fibking.round.guess', guessIndex: 0, roundId: ongoing.round!.roundId, seat },
      userContext('host'),
    );
    if (decision.kind !== 'commit') throw new Error('Expected commit');
    expect(decision.events).toEqual([
      {
        type: 'fibking.round.guessed',
        revelation: { seat, role: 'fibber', revealedAt: 2000 },
      },
    ]);
    // A miss produces no game completion.
    expect(decision.effects).toEqual([]);
    const next = applyDecision(ongoing, decision);
    if (next.phase !== 'ongoing' || next.round === null) {
      throw new Error('Expected the round to keep running');
    }
    expect(next.round.guesses).toEqual([{ seat, role: 'fibber', revealedAt: 2000 }]);
    expect(getFibRoundView(next, 0)).toMatchObject({
      phase: 'ongoing',
      guesses: [{ seat, role: 'fibber', revealedAt: 2000 }],
    });

    expect(
      decideFibCommand(
        next,
        { type: 'fibking.round.guess', guessIndex: 1, roundId: next.round.roundId, seat },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_SEAT_ALREADY_GUESSED });
  });

  it('ends the round on the honest seat through the same path as reveal', () => {
    const ongoing = dealtOngoing(4);
    if (ongoing.round === null) throw new Error('Expected an active round');
    const { honestSeat, guesserSeat } = ongoing.round.roles;
    const guesserUserId = guesserSeat === 0 ? 'host' : `u${guesserSeat}`;
    const honestUserId = honestSeat === 0 ? 'host' : `u${honestSeat}`;
    const guessDecision = decideFibCommand(
      ongoing,
      {
        type: 'fibking.round.guess',
        guessIndex: 0,
        roundId: ongoing.round.roundId,
        seat: honestSeat,
      },
      userContext('host'),
    );
    const revealDecision = decideFibCommand(
      ongoing,
      { type: 'fibking.round.reveal', roundId: ongoing.round.roundId },
      userContext('host'),
    );
    if (guessDecision.kind !== 'commit' || revealDecision.kind !== 'commit') {
      throw new Error('Expected both ending paths to commit');
    }
    expect(guessDecision.events.map((event) => event.type)).toEqual([
      'fibking.round.guessed',
      'fibking.round.ended',
    ]);
    // Both paths complete once; only the guessed ending credits finding the honest seat.
    const guessCompletion = guessDecision.effects.find(
      (effect) => effect.type === 'fibking.game.completed',
    );
    const revealCompletion = revealDecision.effects.find(
      (effect) => effect.type === 'fibking.game.completed',
    );
    const guessPayload = fibkingCompletionPayloadSchema.parse(guessCompletion?.payload);
    const revealPayload = fibkingCompletionPayloadSchema.parse(revealCompletion?.payload);
    expect(guessPayload.completionVersion).toBe(2);
    expect(guessPayload.stats.find((fact) => fact.userId === guesserUserId)).toMatchObject({
      userId: guesserUserId,
      honestFoundRounds: 1,
    });
    expect(guessPayload.stats.find((fact) => fact.userId === honestUserId)).toMatchObject({
      userId: honestUserId,
      honestRevealedRounds: 1,
    });
    expect(revealPayload.completionVersion).toBe(2);
    expect(revealPayload.stats.find((fact) => fact.userId === honestUserId)).toMatchObject({
      userId: honestUserId,
      honestRevealedRounds: 0,
    });
    expect(
      guessDecision.effects.filter((effect) => effect.type === 'fibking.game.completed'),
    ).toHaveLength(1);
    const ended = applyDecision(ongoing, guessDecision);
    if (ended.phase !== 'ended' || ended.round === null) {
      throw new Error('Expected an ended round');
    }
    expect(ended.round.guesses).toEqual([{ seat: honestSeat, role: 'honest', revealedAt: 2000 }]);
    expect(
      decideFibCommand(
        ended,
        {
          type: 'fibking.round.guess',
          guessIndex: 1,
          roundId: ended.round.roundId,
          seat: honestSeat,
        },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_NOT_ONGOING });
  });

  it('credits a revealed fibber only to that seat after the terminal guess', () => {
    let state = dealtOngoing(4);
    if (state.round === null) throw new Error('Expected round');
    const missedSeat = fibberSeat(state);
    const { honestSeat } = state.round.roles;
    state = dispatch(
      state,
      {
        type: 'fibking.round.guess',
        guessIndex: 0,
        roundId: state.round.roundId,
        seat: missedSeat,
      },
      userContext('host'),
    );
    const decision = decideFibCommand(
      state,
      {
        type: 'fibking.round.guess',
        guessIndex: 1,
        roundId: state.round!.roundId,
        seat: honestSeat,
      },
      userContext('host'),
    );
    if (decision.kind === 'reject') throw new Error(decision.reason);
    const completion = decision.effects.find((effect) => effect.type === 'fibking.game.completed');
    const payload = fibkingCompletionPayloadSchema.parse(completion?.payload);
    expect(payload.completionVersion).toBe(2);
    expect(
      payload.stats.find((fact) => fact.userId === (missedSeat === 0 ? 'host' : `u${missedSeat}`)),
    ).toMatchObject({
      userId: missedSeat === 0 ? 'host' : `u${missedSeat}`,
      fibberRounds: 1,
      fibberRevealedCount: 1,
      honestFoundRounds: 0,
      honestRevealedRounds: 0,
    });
  });
});

function completeRound(
  state: FibState,
  word: string,
  definition: string,
  randomSeed = 'role-seed-1',
): FibState {
  if (state.phase !== 'preparing') throw new Error('Expected preparing state');
  const structuredDefinition: FibWordDefinition = {
    coreMeaning: definition,
    usageNote: '常用于说明该词所指事物的具体含义和适用语境。',
  };
  let readyState = dispatch(
    state,
    {
      type: 'fibking.round.updatePreparationStage',
      roundId: state.pendingRound.roundId,
      stage: FIB_PREPARATION_STAGES.selecting,
    },
    systemContext(),
  );
  if (readyState.phase !== 'preparing') throw new Error('Expected preparing state');
  readyState = dispatch(
    readyState,
    {
      type: 'fibking.round.updatePreparationStage',
      roundId: readyState.pendingRound.roundId,
      stage: FIB_PREPARATION_STAGES.finalizing,
    },
    systemContext(),
  );
  if (readyState.phase !== 'preparing') throw new Error('Expected preparing state');
  return dispatch(
    readyState,
    {
      type: 'fibking.round.complete',
      roundId: readyState.pendingRound.roundId,
      word,
      definition: structuredDefinition,
      source: 'local',
    },
    systemContext(randomSeed),
  );
}

it('keeps stored bytes through real phases and an eventless confirmation after reload', () => {
  function reload(state: FibState) {
    const stored = JSON.stringify(state);
    const parsed = FIB_STATE_CODEC.parse(JSON.parse(stored));
    expect(parsed).toEqual(state);
    const restored = fibEngine.normalize(parsed);
    expect(canonicalJson(restored)).toBe(canonicalJson(state));
    expect(JSON.stringify(restored)).toBe(stored);
    return restored;
  }
  const preparing = reload(startPreparing(reload(createFullLobby(2))));
  const viewing = reload(completeRound(preparing, '云朵', '悬浮在空中的水滴或冰晶集合'));
  if (viewing.phase !== 'viewing') throw new Error('Expected viewing');
  const confirm = { type: 'fibking.role.viewed', roundId: viewing.round.roundId } as const;
  const confirmed = dispatch(viewing, confirm, userContext('host'));
  const restored = reload(confirmed);
  const duplicate = fibEngine.decide(
    restored,
    confirm,
    userContext('host', { commandId: 'duplicate' }),
  );
  expect(duplicate).toMatchObject({ kind: 'commit', events: [], effects: [], broadcast: 'none' });
  expect(JSON.stringify(applyDecision(restored, duplicate))).toBe(JSON.stringify(confirmed));
  const active = reload(confirmAllRoleViews(restored));
  reload(
    dispatch(
      active,
      { type: 'fibking.round.reveal', roundId: active.round!.roundId },
      userContext('host'),
    ),
  );
});

describe('FibKing engine configuration and seating', () => {
  it('registers the concrete Fib engine in the exhaustive engine catalog', () => {
    expect(GAME_ENGINE_CATALOG.fibking).toBe(fibEngine);
  });

  it('creates compact lobby state and rejects invalid create config', () => {
    expect(createLobby(8)).toEqual({
      gameType: 'fibking',
      roomCode: '4321',
      hostUserId: 'host',
      phase: 'lobby',
      config: { numberOfPlayers: 8, includesAdultWords: false },
      roster: {},
      usedWords: [],
      pendingRound: null,
      preparationFailure: null,
      round: null,
    });
    expect(() =>
      fibEngine.createInitialState(
        { numberOfPlayers: 3, includesAdultWords: false },
        CREATE_CONTEXT,
      ),
    ).toThrow('Invalid Fib config');
    expect(() =>
      fibEngine.createInitialState(
        { numberOfPlayers: FIB_MAX_PLAYERS + 1, includesAdultWords: false },
        CREATE_CONTEXT,
      ),
    ).toThrow('Invalid Fib config');
    expect(() =>
      fibEngine.createInitialState(
        { numberOfPlayers: Number.POSITIVE_INFINITY, includesAdultWords: false },
        CREATE_CONTEXT,
      ),
    ).toThrow('Invalid Fib config');
  });

  it('uses the shared seat semantics for take, move, leave, kick, and clear', () => {
    let state = takeSeat(createLobby(), 0, 'host', '房主');
    state = takeSeat(state, 1, 'alice', 'Alice');
    state = takeSeat(state, 2, 'alice', 'Alice moved');
    expect(state.roster[1]).toBeUndefined();
    expect(humanAt(state, 2).profile.displayName).toBe('Alice moved');

    expect(
      decideFibCommand(state, { type: 'room.seat.kick', seat: 2 }, userContext('alice')),
    ).toEqual({ kind: 'reject', reason: REASON_NOT_HOST });
    state = dispatch(state, { type: 'room.seat.kick', seat: 2 }, userContext('host'));
    expect(state.roster[2]).toBeUndefined();

    state = takeSeat(state, 3, 'bob', 'Bob');
    state = dispatch(state, { type: 'room.seat.leave' }, userContext('bob'));
    expect(state.roster[3]).toBeUndefined();

    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    expect(getFibOccupiedSeatCount(state)).toBe(4);
    expect(isBotSeat(state.roster, 1)).toBe(true);
    // A bot seat is occupied like any player's: taking it rejects, and only
    // kicking the bot frees it (unified rule, was: take displaced the bot).
    expect(
      decideFibCommand(
        state,
        { type: 'room.seat.take', seat: 1, profile: { displayName: 'A' } },
        userContext('alice'),
      ),
    ).toEqual({
      kind: 'reject',
      reason: 'seat_taken',
    });
    state = dispatch(state, { type: 'room.seat.kick', seat: 1 }, userContext('host'));
    state = takeSeat(state, 1, 'alice', 'Alice');
    expect(isBotSeat(state.roster, 1)).toBe(false);
    expect(getBotSeats(state.roster)).toEqual([2, 3]);
    expect(Object.keys(state.roster)).toHaveLength(4);

    state = dispatch(state, { type: 'room.seat.clear' }, userContext('host'));
    expect(state.roster).toEqual({});
    expect(getFibOccupiedSeatCount(state)).toBe(0);
  });

  it('kicks exactly one bot and restores it only when bots are filled again', () => {
    let state = createFullLobby();
    state = dispatch(state, { type: 'room.seat.kick', seat: 2 }, userContext('host'));

    expect(getBotSeats(state.roster)).toEqual([1, 3]);
    expect(getFibOccupiedSeatCount(state)).toBe(3);
    expect(isBotSeat(state.roster, 2)).toBe(false);
    expect(isBotSeat(state.roster, 3)).toBe(true);
    expect(decideFibCommand(state, { type: 'fibking.roles.assign' }, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_FIB_ROUND_NOT_FULL,
    });

    state = takeSeat(state, 2, 'alice', 'Alice');
    expect(getFibOccupiedSeatCount(state)).toBe(4);
    state = dispatch(state, { type: 'room.seat.leave' }, userContext('alice'));
    expect(getFibOccupiedSeatCount(state)).toBe(3);
    expect(isBotSeat(state.roster, 2)).toBe(false);

    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    expect(getBotSeats(state.roster)).toEqual([1, 2, 3]);
    expect(getFibOccupiedSeatCount(state)).toBe(4);
    expect(isBotSeat(state.roster, 2)).toBe(true);
  });

  it('keeps a kicked real seat empty while bots fill the rest', () => {
    let state = takeSeat(createLobby(), 0, 'host', '房主');
    state = takeSeat(state, 1, 'alice', 'Alice');
    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    state = dispatch(state, { type: 'room.seat.kick', seat: 1 }, userContext('host'));

    expect(state.roster[1]).toBeUndefined();
    expect(isBotSeat(state.roster, 1)).toBe(false);
    expect(isBotSeat(state.roster, 2)).toBe(true);
  });

  it('keeps bot fill and idempotent no-op commands compact', () => {
    let state = createLobby(FIB_MAX_PLAYERS);
    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    expect(getFibOccupiedSeatCount(state)).toBe(FIB_MAX_PLAYERS);
    expect(getBotSeats(state.roster)).toHaveLength(FIB_MAX_PLAYERS);
    // The unified roster stores one small marker per bot seat; at the
    // 20-seat product maximum the lobby document stays under ~0.8 KB.
    expect(JSON.stringify(state).length).toBeLessThan(850);

    const excludedSeat = FIB_MAX_PLAYERS - 1;
    state = dispatch(state, { type: 'room.seat.kick', seat: excludedSeat }, userContext('host'));
    expect(state.roster[excludedSeat]).toBeUndefined();
    expect(getFibOccupiedSeatCount(state)).toBe(FIB_MAX_PLAYERS - 1);
    expect(isBotSeat(state.roster, excludedSeat - 1)).toBe(true);
    expect(JSON.stringify(state).length).toBeLessThan(820);

    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    expect(getBotSeats(state.roster)).toHaveLength(FIB_MAX_PLAYERS);
    expect(decideFibCommand(state, { type: 'room.seat.fillBots' }, userContext('host'))).toEqual({
      kind: 'commit',
      events: [],
      effects: [],
      broadcast: 'none',
      outcome: { kind: 'success' },
    });
  });

  it('supports growth through the product maximum and rejects invalid changes', () => {
    let state = takeSeat(createLobby(8), 7, 'alice');
    expect(
      decideFibCommand(
        state,
        {
          type: 'fibking.config.update',
          config: { numberOfPlayers: 7, includesAdultWords: false },
        },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_OCCUPIED_SEAT_OUT_OF_RANGE });

    state = dispatch(state, { type: 'room.seat.clear' }, userContext('host'));
    state = dispatch(
      state,
      {
        type: 'fibking.config.update',
        config: { numberOfPlayers: FIB_MAX_PLAYERS, includesAdultWords: false },
      },
      userContext('host'),
    );
    expect(state.config.numberOfPlayers).toBe(FIB_MAX_PLAYERS);
    expect(
      decideFibCommand(
        state,
        {
          type: 'fibking.config.update',
          config: { numberOfPlayers: 3, includesAdultWords: false },
        },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_PLAYER_COUNT_INVALID });
    expect(
      decideFibCommand(
        state,
        {
          type: 'fibking.config.update',
          config: { numberOfPlayers: FIB_MAX_PLAYERS + 1, includesAdultWords: false },
        },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_PLAYER_COUNT_INVALID });

    state = dispatch(state, { type: 'room.seat.fillBots' }, userContext('host'));
    state = dispatch(state, { type: 'room.seat.kick', seat: 7 }, userContext('host'));
    // Shrinking past seats still held by bots rejects (unified rule; the old
    // derivation silently dropped out-of-range bots instead).
    expect(
      decideFibCommand(
        state,
        {
          type: 'fibking.config.update',
          config: { numberOfPlayers: 7, includesAdultWords: false },
        },
        userContext('host'),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_OCCUPIED_SEAT_OUT_OF_RANGE });
    state = dispatch(state, { type: 'room.seat.clear' }, userContext('host'));
    state = dispatch(
      state,
      { type: 'fibking.config.update', config: { numberOfPlayers: 7, includesAdultWords: false } },
      userContext('host'),
    );
    expect(state.config.numberOfPlayers).toBe(7);
    expect(getBotSeats(state.roster)).toEqual([]);
  });

  it('updates only the authenticated real player profile in every phase', () => {
    let state = createFullLobby();
    state = dispatch(
      state,
      { type: 'room.profile.update', profile: { displayName: '新名字' } },
      userContext('host'),
    );
    expect(humanAt(state, 0).profile.displayName).toBe('新名字');

    state = startPreparing(state);
    state = completeRound(state, '云朵', '悬浮在空中的水滴或冰晶集合');
    state = dispatch(
      state,
      { type: 'room.profile.update', profile: { avatarFrame: 'frame-1' } },
      userContext('host'),
    );
    expect(humanAt(state, 0).profile.avatarFrame).toBe('frame-1');
  });

  it('locks seat operations outside lobby and rejects controlled-seat room commands', () => {
    const preparing = startPreparing(createFullLobby());
    expect(decideFibCommand(preparing, { type: 'room.seat.leave' }, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_GAME_IN_PROGRESS,
    });
    expect(
      decideFibCommand(
        createFullLobby(),
        { type: 'room.seat.fillBots' },
        userContext('host', { controlledSeat: 1 }),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_CONTROLLED_SEAT_NOT_ALLOWED });
  });
});

describe('FibKing recoverable round workflow', () => {
  it('requires a full room and emits one durable word-generation effect', () => {
    expect(
      decideFibCommand(createLobby(), { type: 'fibking.roles.assign' }, userContext('host')),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_NOT_FULL });

    const state = createFullLobby();
    const decision = decideFibCommand(
      state,
      { type: 'fibking.roles.assign' },
      userContext('host', { commandId: 'round-a', randomSeed: 'unrelated-seed' }),
    );
    expect(decision).toEqual({
      kind: 'commit',
      events: [
        {
          type: 'fibking.round.preparing',
          pendingRound: {
            roundId: 'fib-round:round-a',
            requestedAt: 2_000,
            stage: FIB_PREPARATION_STAGES.queued,
          },
        },
      ],
      effects: [
        {
          type: 'fibking.word.select',
          payload: { roundId: 'fib-round:round-a', avoidWords: [], participantUserIds: ['host'] },
        },
      ],
      broadcast: 'state',
      outcome: { kind: 'success' },
    });
  });

  it('accepts only the system completion for the current pending round', () => {
    let preparing = startPreparing(createFullLobby());
    const roundId = preparing.phase === 'preparing' ? preparing.pendingRound.roundId : '';
    const command = {
      type: 'fibking.round.complete',
      roundId,
      word: '海浪',
      definition: {
        coreMeaning: '海水受到风力等作用后形成的起伏波动。',
        usageNote: '常用于描述海面连续起伏并向岸边传播的现象。',
      },
      source: 'local',
    } as const;

    expect(decideFibCommand(preparing, command, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_SYSTEM_ACTOR_REQUIRED,
    });
    expect(
      decideFibCommand(preparing, { ...command, roundId: 'stale-round' }, systemContext()),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_MISMATCH });
    expect(decideFibCommand(preparing, command, systemContext())).toEqual({
      kind: 'reject',
      reason: REASON_FIB_PREPARATION_STAGE_INVALID,
    });

    preparing = dispatch(
      preparing,
      {
        type: 'fibking.round.updatePreparationStage',
        roundId,
        stage: FIB_PREPARATION_STAGES.selecting,
      },
      systemContext(),
    );
    preparing = dispatch(
      preparing,
      {
        type: 'fibking.round.updatePreparationStage',
        roundId,
        stage: FIB_PREPARATION_STAGES.finalizing,
      },
      systemContext(),
    );
    const completionDecision = decideFibCommand(preparing, command, systemContext('roles-a'));
    expect(completionDecision).toMatchObject({
      kind: 'commit',
      effects: [
        {
          type: 'fibking.word.recordUsage',
          payload: {
            roundId,
            word: '海浪',
            source: 'local',
            usedAt: 2_100,
            participantUserIds: ['host'],
          },
        },
      ],
    });
    const dealt = applyDecision(preparing, completionDecision);
    expect(dealt.phase).toBe('viewing');
    if (dealt.phase !== 'viewing') throw new Error('Expected viewing state');
    expect(dealt.round.roles.guesserSeat).not.toBe(dealt.round.roles.honestSeat);
    expect(getFibRole(dealt.round.roles, dealt.round.roles.guesserSeat)).toBe('guesser');
    expect(getFibRole(dealt.round.roles, dealt.round.roles.honestSeat)).toBe('honest');
    expect(dealt.usedWords).toEqual(['海浪']);
    expect(confirmAllRoleViews(dealt).phase).toBe('ongoing');
  });

  it('accepts only monotonic system preparation stages for the current round', () => {
    let preparing = startPreparing(createFullLobby());
    if (preparing.phase !== 'preparing') throw new Error('Expected preparing state');
    const roundId = preparing.pendingRound.roundId;
    const selectingCommand = {
      type: 'fibking.round.updatePreparationStage',
      roundId,
      stage: FIB_PREPARATION_STAGES.selecting,
    } as const;

    expect(preparing.pendingRound.stage).toBe(FIB_PREPARATION_STAGES.queued);
    expect(decideFibCommand(preparing, selectingCommand, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_SYSTEM_ACTOR_REQUIRED,
    });
    expect(
      decideFibCommand(preparing, { ...selectingCommand, roundId: 'stale-round' }, systemContext()),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_ROUND_MISMATCH });
    expect(
      decideFibCommand(
        preparing,
        { ...selectingCommand, stage: FIB_PREPARATION_STAGES.finalizing },
        systemContext(),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_PREPARATION_STAGE_INVALID });

    preparing = dispatch(preparing, selectingCommand, systemContext());
    if (preparing.phase !== 'preparing') throw new Error('Expected preparing state');
    expect(preparing.pendingRound.stage).toBe(FIB_PREPARATION_STAGES.selecting);
    expect(decideFibCommand(preparing, selectingCommand, systemContext())).toEqual({
      kind: 'reject',
      reason: REASON_FIB_PREPARATION_STAGE_INVALID,
    });
    preparing = dispatch(
      preparing,
      {
        type: 'fibking.round.updatePreparationStage',
        roundId,
        stage: FIB_PREPARATION_STAGES.finalizing,
      },
      systemContext(),
    );
    if (preparing.phase !== 'preparing') throw new Error('Expected preparing state');
    expect(preparing.pendingRound.stage).toBe(FIB_PREPARATION_STAGES.finalizing);
  });

  it('records terminal preparation failure and lets the host retry or return to the lobby', () => {
    const preparing = startPreparing(createFullLobby(), 'failed-round');
    if (preparing.phase !== 'preparing') throw new Error('Expected preparing state');
    const failed = dispatch(
      preparing,
      {
        type: 'fibking.round.failPreparation',
        roundId: preparing.pendingRound.roundId,
        failureCode: 'selectionFailed',
      },
      systemContext(),
    );

    expect(failed).toMatchObject({
      phase: 'preparationFailed',
      pendingRound: null,
      preparationFailure: {
        roundId: 'fib-round:failed-round',
        requestedAt: 2_000,
        failedAt: 2_100,
        failureCode: 'selectionFailed',
      },
    });
    expect(getFibLifecycle(failed)).toBe('ongoing');
    expect(
      decideFibCommand(
        failed,
        { type: 'fibking.roles.assign' },
        userContext('host', { commandId: 'retry-round' }),
      ),
    ).toMatchObject({ kind: 'commit' });

    const lobby = dispatch(
      failed,
      { type: 'fibking.game.restart', roundId: preparing.pendingRound.roundId, wasEnded: false },
      userContext('host'),
    );
    expect(lobby.phase).toBe('lobby');
    expect(lobby.preparationFailure).toBeNull();
  });

  it('supports restarting preparation without losing seats or word history', () => {
    let state = completeRound(
      startPreparing(createFullLobby()),
      '灯塔',
      '建在岸边用于指引船只航行方向的高塔。',
    );
    state = dispatch(
      confirmAllRoleViews(state),
      { type: 'fibking.round.reveal', roundId: state.round!.roundId },
      userContext('host'),
    );
    if (state.phase !== 'ended') throw new Error('Expected ended state');
    state = dispatch(
      state,
      { type: 'fibking.game.restart', roundId: state.round.roundId, wasEnded: true },
      userContext('host'),
    );
    state = startPreparing(state, 'round-b');
    if (state.phase !== 'preparing') throw new Error('Expected preparing state');
    const roster = state.roster;
    state = dispatch(
      state,
      { type: 'fibking.game.restart', roundId: state.pendingRound.roundId, wasEnded: false },
      userContext('host'),
    );

    expect(state.phase).toBe('lobby');
    expect(state.roster).toBe(roster);
    expect(state.usedWords).toEqual(['灯塔']);
    expect(getBotSeats(state.roster)).toEqual([1, 2, 3]);
  });

  it('restarts each non-lobby phase atomically without completing an unfinished game', () => {
    const preparing = startPreparing(createFullLobby(), 'restart-round');
    if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
    const roundId = preparing.pendingRound.roundId;
    const failed = dispatch(
      preparing,
      { type: 'fibking.round.failPreparation', roundId, failureCode: 'selectionFailed' },
      systemContext(),
    );
    const viewing = completeRound(preparing, '灯塔', '建在岸边用于指引船只航行方向的高塔。');
    const ongoing = confirmAllRoleViews(viewing);
    const ended = dispatch(
      ongoing,
      { type: 'fibking.round.reveal', roundId: ongoing.round!.roundId },
      userContext('host'),
    );

    for (const state of [preparing, failed, viewing, ongoing, ended]) {
      const command: FibCommand = {
        type: 'fibking.game.restart',
        roundId,
        wasEnded: state.phase === 'ended',
      };
      const decision = decideFibCommand(state, command, userContext('host'));
      expect(decision.kind).toBe('commit');
      if (decision.kind !== 'commit') throw new Error('Expected restart to commit');
      expect(decision.effects).toEqual([]);
      const reset = applyDecision(state, decision);
      expect(reset).toMatchObject({
        phase: 'lobby',
        roster: state.roster,
        config: state.config,
        usedWords: state.usedWords,
        round: null,
        pendingRound: null,
        preparationFailure: null,
      });
    }
  });

  it('rejects unauthorized and stale restart confirmations', () => {
    const preparing = startPreparing(createFullLobby(), 'restart-round');
    if (preparing.phase !== 'preparing') throw new Error('Expected preparation');
    const command: FibCommand = {
      type: 'fibking.game.restart',
      roundId: preparing.pendingRound.roundId,
      wasEnded: false,
    };
    expect(decideFibCommand(preparing, command, userContext('alice'))).toEqual({
      kind: 'reject',
      reason: REASON_NOT_HOST,
    });
    expect(
      decideFibCommand(preparing, command, userContext('host', { controlledSeat: 1 })),
    ).toEqual({
      kind: 'reject',
      reason: REASON_CONTROLLED_SEAT_NOT_ALLOWED,
    });
    const reset = dispatch(preparing, command, userContext('host'));
    expect(
      decideFibCommand(
        reset,
        {
          type: 'fibking.round.failPreparation',
          roundId: command.roundId,
          failureCode: 'selectionFailed',
        },
        systemContext(),
      ).kind,
    ).toBe('reject');
    const next = startPreparing(reset, 'next-round');
    expect(decideFibCommand(next, command, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_FIB_ROUND_MISMATCH,
    });
    const viewing = completeRound(preparing, '灯塔', '建在岸边用于指引船只航行方向的高塔。');
    const ended = dispatch(
      confirmAllRoleViews(viewing),
      { type: 'fibking.round.reveal', roundId: viewing.round!.roundId },
      userContext('host'),
    );
    expect(decideFibCommand(ended, command, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_FIB_ROUND_MISMATCH,
    });
  });

  it('requires restart before the next round and preserves seats and used words', () => {
    let state = completeRound(
      startPreparing(createFullLobby()),
      '灯塔',
      '建在岸边用于指引船只航行方向的高塔。',
    );
    state = dispatch(
      confirmAllRoleViews(state),
      { type: 'fibking.round.reveal', roundId: state.round!.roundId },
      userContext('host'),
    );
    if (state.phase !== 'ended') throw new Error('Expected ended state');
    const roster = state.roster;

    expect(decideFibCommand(state, { type: 'fibking.roles.assign' }, userContext('host'))).toEqual({
      kind: 'reject',
      reason: REASON_FIB_ROUND_MISMATCH,
    });
    state = dispatch(
      state,
      { type: 'fibking.game.restart', roundId: state.round.roundId, wasEnded: true },
      userContext('host'),
    );
    const nextDecision = decideFibCommand(
      state,
      { type: 'fibking.roles.assign' },
      userContext('host', { commandId: 'round-next' }),
    );
    expect(nextDecision.kind).toBe('commit');
    if (nextDecision.kind !== 'commit') throw new Error('Expected next-round commit');
    expect(nextDecision.effects).toEqual([
      {
        type: 'fibking.word.select',
        payload: {
          roundId: 'fib-round:round-next',
          avoidWords: ['灯塔'],
          participantUserIds: ['host'],
        },
      },
    ]);
    state = applyDecision(state, nextDecision);
    expect(state.roster).toBe(roster);
    expect(state.usedWords).toEqual(['灯塔']);
    expect(state.phase).toBe('preparing');

    if (state.phase !== 'preparing') throw new Error('Expected preparing state');
    state = dispatch(
      state,
      {
        type: 'fibking.round.updatePreparationStage',
        roundId: state.pendingRound.roundId,
        stage: FIB_PREPARATION_STAGES.selecting,
      },
      systemContext(),
    );
    if (state.phase !== 'preparing') throw new Error('Expected preparing state');
    state = dispatch(
      state,
      {
        type: 'fibking.round.updatePreparationStage',
        roundId: state.pendingRound.roundId,
        stage: FIB_PREPARATION_STAGES.finalizing,
      },
      systemContext(),
    );
    if (state.phase !== 'preparing') throw new Error('Expected preparing state');
    expect(
      decideFibCommand(
        state,
        {
          type: 'fibking.round.complete',
          roundId: state.pendingRound.roundId,
          word: '灯塔',
          definition: {
            coreMeaning: '这是一个已经在当前房间使用过的重复词语。',
            usageNote: '该测试释义用于验证重复词语会在开始轮次前被拒绝。',
          },
          source: 'local',
        },
        systemContext(),
      ),
    ).toEqual({ kind: 'reject', reason: REASON_FIB_WORD_REUSED });
  });

  it('redraws an ongoing round while preserving seats and used-word exclusion', () => {
    const ongoing = completeRound(
      startPreparing(createFullLobby()),
      '山谷',
      '两座山之间低洼而狭长的地带或空间。',
    );
    const roster = ongoing.roster;
    const usedWords = ongoing.usedWords;

    const redrawDecision = decideFibCommand(
      ongoing,
      { type: 'fibking.roles.assign' },
      userContext('host', { commandId: 'redraw-round' }),
    );
    expect(redrawDecision).toMatchObject({
      kind: 'commit',
      effects: [
        {
          type: 'fibking.word.select',
          payload: { roundId: 'fib-round:redraw-round', avoidWords: ['山谷'] },
        },
      ],
    });

    const preparing = applyDecision(ongoing, redrawDecision);
    expect(preparing).toMatchObject({
      phase: 'preparing',
      pendingRound: { roundId: 'fib-round:redraw-round' },
      preparationFailure: null,
      round: null,
    });
    expect(preparing.roster).toBe(roster);
    expect(preparing.usedWords).toBe(usedWords);
  });

  it('rejects another start while preparing', () => {
    const preparing = startPreparing(createFullLobby());
    expect(
      decideFibCommand(preparing, { type: 'fibking.roles.assign' }, userContext('host')),
    ).toEqual({
      kind: 'reject',
      reason: REASON_FIB_ROUND_ALREADY_ONGOING,
    });
  });

  it('maps game phases to the shared lifecycle without renaming domain phases', () => {
    const lobby = createFullLobby();
    const preparing = startPreparing(lobby);
    const viewing = completeRound(preparing, '山谷', '两座山之间低洼而狭长的地带或空间。');
    const ongoing = confirmAllRoleViews(viewing);
    const ended = dispatch(
      ongoing,
      { type: 'fibking.round.reveal', roundId: ongoing.round!.roundId },
      userContext('host'),
    );

    expect(getFibLifecycle(lobby)).toBe('setup');
    expect(getFibLifecycle(preparing)).toBe('ongoing');
    expect(getFibLifecycle(viewing)).toBe('ongoing');
    expect(getFibLifecycle(ongoing)).toBe('ongoing');
    expect(getFibLifecycle(ended)).toBe('ended');
  });

  it('derives one authoritative round view for every seat perspective', () => {
    const ongoing = confirmAllRoleViews(
      completeRound(
        startPreparing(createFullLobby()),
        '山谷',
        '两座山之间低洼而狭长的地带或空间。',
        'visibility-seed',
      ),
    );
    if (ongoing.phase !== 'ongoing') throw new Error('Expected ongoing state');

    const { guesserSeat, honestSeat } = ongoing.round.roles;
    const fibberSeat = [0, 1, 2, 3].find((seat) => seat !== guesserSeat && seat !== honestSeat);
    if (fibberSeat === undefined) throw new Error('Expected a Fibber seat');

    expect(getFibUserSeat(ongoing, 'host')).toBe(0);
    expect(getFibUserSeat(ongoing, 'missing')).toBeNull();
    expect(getFibRoundView(ongoing, guesserSeat)).toMatchObject({
      viewerRole: 'guesser',
      word: '山谷',
      definition: null,
      guesserSeat,
      honestSeat: null,
    });
    expect(getFibRoundView(ongoing, honestSeat)).toMatchObject({
      viewerRole: 'honest',
      word: '山谷',
      definition: {
        coreMeaning: '两座山之间低洼而狭长的地带或空间。',
        usageNote: '常用于说明该词所指事物的具体含义和适用语境。',
      },
      guesserSeat,
      honestSeat: null,
    });
    expect(getFibRoundView(ongoing, fibberSeat)).toMatchObject({
      viewerRole: 'fibber',
      word: '山谷',
      definition: null,
      guesserSeat,
      honestSeat: null,
    });
    expect(getFibRoundView(ongoing, null)).toMatchObject({
      phase: 'ongoing',
      viewerSeat: null,
      viewerRole: null,
      word: '山谷',
      definition: {
        coreMeaning: '两座山之间低洼而狭长的地带或空间。',
        usageNote: '常用于说明该词所指事物的具体含义和适用语境。',
      },
      guesserSeat,
      honestSeat: null,
    });

    const ended = dispatch(
      ongoing,
      { type: 'fibking.round.reveal', roundId: ongoing.round.roundId },
      userContext('host'),
    );
    expect(getFibRoundView(ended, null)).toMatchObject({
      phase: 'ended',
      viewerRole: null,
      word: '山谷',
      definition: {
        coreMeaning: '两座山之间低洼而狭长的地带或空间。',
        usageNote: '常用于说明该词所指事物的具体含义和适用语境。',
      },
      guesserSeat,
      honestSeat,
    });
    expect(() => getFibRoundView(ended, 4)).toThrow('Invalid Fib viewer seat: 4');
  });
});
