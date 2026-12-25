/**
 * Decrypto client fixtures driven through the real engine, including a complete match.
 */

import {
  DECRYPTO_TEAMS,
  type DecryptoClueTriple,
  type DecryptoCode,
  type DecryptoCommand,
  decryptoEngine,
  type DecryptoHistoryEntry,
  type DecryptoInternalCommand,
  type DecryptoKeywordSets,
  type DecryptoState,
  type DecryptoTeam,
  type DecryptoView,
  DEFAULT_DECRYPTO_CONFIG,
  getDecryptoSubmissions,
} from '@game-judge/game-engine/games/decrypto/public';

import type { ReviewTestRounds } from './reviewTestRounds';

type CommandContext = Parameters<typeof decryptoEngine.decide>[2];

function context(
  userId: string,
  commandId: string,
  options: { readonly controlledSeat?: number | null; readonly nowMs?: number } = {},
): CommandContext {
  return {
    actor: { kind: 'user', userId },
    controlledSeat: options.controlledSeat ?? null,
    nowMs: options.nowMs ?? 1000,
    commandId,
    randomSeed: commandId,
  };
}

function systemContext(commandId: string, nowMs = 1000): CommandContext {
  return {
    actor: { kind: 'system', effectId: commandId },
    controlledSeat: null,
    nowMs,
    commandId,
    randomSeed: commandId,
  };
}

/**
 * Applies one command and fails the fixture immediately if the engine rejects it. The command id,
 * and with it the random seed, is the command type unless `options.commandId` names another.
 */
export function driveDecryptoTestCommand(
  state: DecryptoState,
  command: DecryptoCommand,
  userId = 'host',
  options: {
    readonly controlledSeat?: number | null;
    readonly nowMs?: number;
    readonly commandId?: string;
  } = {},
): DecryptoState {
  const decision = decryptoEngine.decide(
    state,
    command,
    context(userId, options.commandId ?? command.type, options),
  );
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(decryptoEngine.evolve, state);
}

function driveInternalCommand(
  state: DecryptoState,
  command: DecryptoInternalCommand,
  commandId: string,
  nowMs = 1000,
): DecryptoState {
  const decision = decryptoEngine.decide(state, command, systemContext(commandId, nowMs));
  if (decision.kind === 'reject') throw new Error(`rejected: ${decision.reason}`);
  return decision.events.reduce(decryptoEngine.evolve, state);
}

/** A full four-seat lobby with two people and two bots. */
export function buildDecryptoTestLobby(numberOfPlayers = 4): DecryptoState {
  let state = decryptoEngine.createInitialState(
    { ...DEFAULT_DECRYPTO_CONFIG, numberOfPlayers },
    { roomCode: '1234', hostUserId: 'host', nowMs: 1000, commandId: 'create' },
  );
  state = driveDecryptoTestCommand(state, {
    type: 'room.seat.take',
    seat: 0,
    profile: { displayName: '房主' },
  });
  state = driveDecryptoTestCommand(
    state,
    { type: 'room.seat.take', seat: 1, profile: { displayName: '小明' } },
    'u1',
  );
  return driveDecryptoTestCommand(state, { type: 'room.seat.fillBots' });
}

/** Begins the game and opens the host-only team assignment phase. */
export function startDecryptoTestGame(from: DecryptoState): DecryptoState {
  return driveDecryptoTestCommand(from, { type: 'decrypto.game.begin' });
}

/** Confirms teams and completes the asynchronous word selection through its internal command. */
export function prepareDecryptoTestGame(from: DecryptoState): DecryptoState {
  const state = driveDecryptoTestCommand(from, { type: 'decrypto.teams.confirm' });
  return completeWordSelection(state);
}

function completeWordSelection(state: DecryptoState): DecryptoState {
  if (state.phase.kind !== 'preparing') throw new Error('Expected word preparation');
  return driveInternalCommand(
    state,
    {
      type: 'decrypto.words.selected',
      requestId: state.phase.requestId,
      keywords: {
        blue: ['苹果', '桥梁', '火山', '钢琴'],
        purple: ['月亮', '雨伞', '沙漠', '冰箱'],
      },
    },
    'words-selected',
  );
}

function seatActor(
  state: DecryptoState,
  seat: number,
): {
  readonly userId: string;
  readonly controlledSeat: number | null;
} {
  const occupant = state.roster[seat];
  if (occupant === null || occupant === undefined) throw new Error(`Missing seat ${seat}`);
  return 'userId' in occupant
    ? { userId: occupant.userId, controlledSeat: null }
    : { userId: state.hostUserId, controlledSeat: seat };
}

/** The open round of a playing game: the round a seat's clue or guess command names. */
export function playingRound(state: DecryptoState): number {
  if (state.phase.kind !== 'playing') throw new Error('Expected a playing game');
  return state.phase.game.round;
}

/** Applies `command` for the occupant of `seat`: its user, or the host for a bot seat. */
export function submitDecryptoTestAsSeat(
  state: DecryptoState,
  seat: number,
  command: DecryptoCommand,
  nowMs?: number,
): DecryptoState {
  const actor = seatActor(state, seat);
  return driveDecryptoTestCommand(state, command, actor.userId, {
    controlledSeat: actor.controlledSeat,
    ...(nowMs === undefined ? {} : { nowMs }),
  });
}

function wrongCode(code: DecryptoCode): DecryptoCode {
  const replacement = [1, 2, 3, 4].find((value) => !code.includes(value));
  if (replacement === undefined) throw new Error('A Decrypto code must leave one unused number');
  return [replacement, code[1], code[2]];
}

/** Both encryptors hand in `{team}线索一…三`, which opens the round's guess step. */
export function submitDecryptoTestClues(state: DecryptoState): DecryptoState {
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'encrypt')
    throw new Error('Expected the clue step');
  const { round } = state.phase.game;
  for (const team of DECRYPTO_TEAMS) {
    state = submitDecryptoTestAsSeat(state, decryptoTestSeat(state, team, 'encryptor'), {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round,
      clues: [`${team}线索一`, `${team}线索二`, `${team}线索三`],
    });
  }
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'guess')
    throw new Error('Expected the guess step');
  return state;
}

/** The seat of a team's encryptor, or of its first other member (the decoder). */
export function decryptoTestSeat(
  state: DecryptoState,
  team: 'blue' | 'purple',
  role: 'encryptor' | 'decoder',
): number {
  if (state.phase.kind !== 'playing') throw new Error('Expected a playing game');
  const game = state.phase.game;
  const encryptor = game.encryptors?.[team];
  if (encryptor === undefined || encryptor === null) throw new Error(`Missing ${team} encryptor`);
  if (role === 'encryptor') return encryptor;
  const decoder = Object.entries(game.assignments).find(
    ([seat, assignedTeam]) => assignedTeam === team && Number(seat) !== encryptor,
  )?.[0];
  if (decoder === undefined) throw new Error(`Missing ${team} decoder`);
  return Number(decoder);
}

/**
 * Both decoders answer wrong (and from round 2 intercept wrong), so the round stops at the first
 * reveal stage.
 */
export function submitDecryptoTestGuesses(state: DecryptoState): DecryptoState {
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'guess')
    throw new Error('Expected the guess phase');
  for (const team of DECRYPTO_TEAMS) {
    if (state.phase.kind !== 'playing') throw new Error('Expected the guess phase');
    const currentGame = state.phase.game;
    const decoder = decryptoTestSeat(state, team, 'decoder');
    state = submitDecryptoTestAsSeat(state, decoder, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: state.gameSequence,
      round: currentGame.round,
      guess: wrongCode(currentGame.codes[team]),
    });
    if (currentGame.round > 1) {
      state = submitDecryptoTestAsSeat(state, decoder, {
        type: 'decrypto.guess.submit',
        kind: 'intercept',
        gameSequence: state.gameSequence,
        round: currentGame.round,
        guess: wrongCode(currentGame.codes[team === 'blue' ? 'purple' : 'blue']),
      });
    }
  }
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'reveal')
    throw new Error('Expected the reveal step');
  return state;
}

function submitRoundActions(state: DecryptoState): DecryptoState {
  return advanceRevealToCompletion(submitDecryptoTestGuesses(submitDecryptoTestClues(state)));
}

/** Runs the reveal timer once: the next stage of the staged reveal opens. */
export function advanceDecryptoTestReveal(
  state: DecryptoState,
  commandId = 'reveal',
): DecryptoState {
  const command = decryptoRevealCommand(state);
  return driveInternalCommand(state, command, commandId, command.revealAt);
}

/** The exact scheduled command for the current reveal, shared with offline preview. */
export function decryptoRevealCommand(state: DecryptoState) {
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'reveal')
    throw new Error('Expected the reveal step');
  const game = state.phase.game;
  const revealAt = game.revealAt;
  const activeTeam = game.activeTeam;
  if (revealAt === null || activeTeam === null)
    throw new Error('Reveal step is missing its timer or active team');
  return {
    type: 'decrypto.reveal.advance',
    gameSequence: state.gameSequence,
    round: game.round,
    team: activeTeam,
    revealIndex: game.revealIndex,
    revealAt,
  } as const;
}

function advanceRevealToCompletion(state: DecryptoState): DecryptoState {
  let revealNumber = 0;
  while (state.phase.kind === 'playing' && state.phase.game.step === 'reveal') {
    state = advanceDecryptoTestReveal(state, `reveal-${revealNumber}`);
    revealNumber += 1;
  }
  if (revealNumber === 0) throw new Error('Expected staged reveal to run');
  return state;
}

function submitTiebreak(state: DecryptoState): DecryptoState {
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'tiebreakSubmit')
    throw new Error('Expected tiebreak submission');
  for (const team of DECRYPTO_TEAMS) {
    if (state.phase.kind !== 'playing' || state.phase.game.step !== 'tiebreakSubmit')
      throw new Error('Expected tiebreak submission');
    const seat = Object.entries(state.phase.game.assignments).find(
      ([, assignedTeam]) => assignedTeam === team,
    )?.[0];
    if (seat === undefined) throw new Error(`Missing ${team} tiebreak submitter`);
    state = submitDecryptoTestAsSeat(state, Number(seat), {
      type: 'decrypto.tiebreak.submit',
      gameSequence: state.gameSequence,
      guesses: [`${team}词一`, `${team}词二`, `${team}词三`, `${team}词四`],
    });
  }
  return state;
}

/** Plays the first round to its completed reveal, where the host continues. */
export function buildDecryptoRoundCompleteTestGame(from: DecryptoState): DecryptoState {
  const state = submitRoundActions(
    from.phase.kind === 'playing'
      ? from
      : from.phase.kind === 'preparing'
        ? completeWordSelection(from)
        : prepareDecryptoTestGame(from.phase.kind === 'teams' ? from : startDecryptoTestGame(from)),
  );
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'continue')
    throw new Error('Expected the first round to continue');
  return state;
}

/** Plays the first round (both teams decode wrong) and stops at round 2's clue writing. */
export function buildDecryptoSecondRoundTestGame(from: DecryptoState): DecryptoState {
  const roundComplete = buildDecryptoRoundCompleteTestGame(from);
  const state = driveDecryptoTestCommand(roundComplete, {
    type: 'decrypto.reveal.continue',
    gameSequence: roundComplete.gameSequence,
  });
  if (
    state.phase.kind !== 'playing' ||
    state.phase.game.round !== 2 ||
    state.phase.game.step !== 'encrypt'
  )
    throw new Error('Expected round 2 clue writing');
  return state;
}

/** Plays two rounds with both teams misdecoding, so the match is level at the tiebreak's writing. */
export function buildDecryptoTiebreakSubmitTestGame(from: DecryptoState): DecryptoState {
  const state = submitRoundActions(buildDecryptoSecondRoundTestGame(from));
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'tiebreakSubmit')
    throw new Error('Expected tiebreak submission');
  return state;
}

/** Plays two rounds and stops at the host's tiebreak judgement. */
export function buildDecryptoTiebreakTestGame(from: DecryptoState): DecryptoState {
  const state = submitTiebreak(buildDecryptoTiebreakSubmitTestGame(from));
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'tiebreakJudge')
    throw new Error('Expected host tiebreak judgement');
  return state;
}

type DecryptoTestJudgement = [boolean, boolean, boolean, boolean];

interface DecryptoTestJudgements {
  readonly blue: DecryptoTestJudgement;
  readonly purple: DecryptoTestJudgement;
}

/** Plays two rounds, reaches the real tiebreak, and settles it: blue 2:1 unless told otherwise. */
export function endDecryptoTestGame(
  from: DecryptoState,
  judgements: DecryptoTestJudgements = {
    blue: [true, true, false, false],
    purple: [true, false, false, false],
  },
): DecryptoState {
  return settleDecryptoTestTiebreak(buildDecryptoTiebreakSubmitTestGame(from), judgements);
}

/** From the tiebreak's writing: both teams submit four guesses and the host judges them. */
export function settleDecryptoTestTiebreak(
  from: DecryptoState,
  judgements: DecryptoTestJudgements,
): DecryptoState {
  let state = submitTiebreak(from);
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'tiebreakJudge')
    throw new Error('Expected host tiebreak judgement');
  state = driveDecryptoTestCommand(state, {
    type: 'decrypto.tiebreak.judge',
    team: 'blue',
    correct: judgements.blue,
  });
  state = driveDecryptoTestCommand(state, {
    type: 'decrypto.tiebreak.judge',
    team: 'purple',
    correct: judgements.purple,
  });
  if (state.phase.kind !== 'ended') throw new Error('Expected a settled game');
  return state;
}

/** One team's round as the table writes it: the code and its three clues. */
export interface DecryptoTestRoundPlay {
  readonly code: DecryptoCode;
  readonly clues: DecryptoClueTriple;
}

/**
 * A match written out as data: both teams' words, the settled history the engine must reproduce
 * entry for entry, and the round left open after it (null when the history ends the match).
 */
export interface DecryptoRoundsTestData {
  readonly keywords: DecryptoKeywordSets;
  readonly history: Readonly<Record<DecryptoTeam, readonly DecryptoHistoryEntry[]>>;
  readonly current: Readonly<Record<DecryptoTeam, DecryptoTestRoundPlay>> | null;
}

/**
 * Where `buildDecryptoRoundsTestGame` stops. With an open round (`current`): `encrypt` is its clue
 * writing, `guess` follows both encryptors' clues, and `submitDecodeFor` has that team's decoder
 * decode right first, leaving its interception. Without one, the history's last round stops at
 * `reveal` (both teams answered, the staged reveal at its first stage), `continue` (settled, the
 * host continues) or `tiebreakSubmit` (settled level after the last round or the second
 * miscommunication).
 */
export type DecryptoRoundsTestStop =
  | { readonly stopAt: 'encrypt' }
  | { readonly stopAt: 'guess'; readonly submitDecodeFor?: DecryptoTeam }
  | { readonly stopAt: 'reveal' | 'continue' | 'tiebreakSubmit' };

/** Command ids tried per round to open it with the table's codes; covers every code pair. */
const DECRYPTO_ROUND_SEED_LIMIT = 8192;

function otherTeam(team: DecryptoTeam): DecryptoTeam {
  return team === 'blue' ? 'purple' : 'blue';
}

function sameCode(left: DecryptoCode, right: DecryptoCode): boolean {
  return left.every((value, index) => value === right[index]);
}

function formatCodes(codes: Readonly<Record<DecryptoTeam, DecryptoCode>>): string {
  return `blue ${codes.blue.join('-')}, purple ${codes.purple.join('-')}`;
}

/**
 * Opens round `round` with `codes`: a new round's codes come from the seed of the command that
 * opens it (words.selected for round 1, reveal.continue after), so command ids are tried in turn
 * against the pure `decide` until one yields both teams' codes.
 */
function openDecryptoTestRound(
  state: DecryptoState,
  round: number,
  codes: Readonly<Record<DecryptoTeam, DecryptoCode>>,
  keywords: DecryptoKeywordSets,
): DecryptoState {
  for (let index = 0; index < DECRYPTO_ROUND_SEED_LIMIT; index += 1) {
    const commandId = `decrypto-round-${round}:${index}`;
    const decision =
      round === 1
        ? decideWordSelection(state, keywords, commandId)
        : decryptoEngine.decide(
            state,
            { type: 'decrypto.reveal.continue', gameSequence: state.gameSequence },
            context(state.hostUserId, commandId),
          );
    if (decision.kind === 'reject')
      throw new Error(`rejected opening round ${round}: ${decision.reason}`);
    const next = decision.events.reduce(decryptoEngine.evolve, state);
    if (next.phase.kind !== 'playing' || next.phase.game.round !== round)
      throw new Error(`Expected round ${round} to open`);
    const opened = next.phase.game.codes;
    if (sameCode(opened.blue, codes.blue) && sameCode(opened.purple, codes.purple)) return next;
  }
  throw new Error(
    `No command id below ${DECRYPTO_ROUND_SEED_LIMIT} opens round ${round} with ${formatCodes(codes)}`,
  );
}

function decideWordSelection(
  state: DecryptoState,
  keywords: DecryptoKeywordSets,
  commandId: string,
): ReturnType<typeof decryptoEngine.decide> {
  if (state.phase.kind !== 'preparing') throw new Error('Expected word preparation');
  return decryptoEngine.decide(
    state,
    { type: 'decrypto.words.selected', requestId: state.phase.requestId, keywords },
    systemContext(commandId),
  );
}

function submitTestClues(
  state: DecryptoState,
  plays: Readonly<Record<DecryptoTeam, DecryptoTestRoundPlay>>,
): DecryptoState {
  for (const team of DECRYPTO_TEAMS) {
    state = submitDecryptoTestAsSeat(state, decryptoTestSeat(state, team, 'encryptor'), {
      type: 'decrypto.clues.submit',
      gameSequence: state.gameSequence,
      round: playingRound(state),
      clues: plays[team].clues,
    });
  }
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'guess')
    throw new Error('Expected the guess step after both teams wrote clues');
  return state;
}

/** Replays one settled round of the table: clues, decodes, interceptions, the staged reveal. */
function replayDecryptoTestRound(
  state: DecryptoState,
  keywords: DecryptoKeywordSets,
  blue: DecryptoHistoryEntry,
  purple: DecryptoHistoryEntry,
): DecryptoState {
  const entries = { blue, purple } as const;
  state = openDecryptoTestRound(
    state,
    blue.round,
    { blue: blue.code, purple: purple.code },
    keywords,
  );
  state = submitTestClues(state, entries);
  for (const team of DECRYPTO_TEAMS) {
    const decoder = decryptoTestSeat(state, team, 'decoder');
    state = submitDecryptoTestAsSeat(state, decoder, {
      type: 'decrypto.guess.submit',
      kind: 'decode',
      gameSequence: state.gameSequence,
      round: playingRound(state),
      guess: entries[team].decode,
    });
    // A team's entry records the other team's interception of its code.
    const interception = entries[otherTeam(team)].intercept;
    if (interception !== null) {
      state = submitDecryptoTestAsSeat(state, decoder, {
        type: 'decrypto.guess.submit',
        kind: 'intercept',
        gameSequence: state.gameSequence,
        round: playingRound(state),
        guess: interception,
      });
    }
  }
  if (state.phase.kind !== 'playing' || state.phase.game.step !== 'reveal')
    throw new Error(`Expected round ${blue.round} to reveal after both teams answered`);
  return state;
}

/**
 * Plays a match from the lobby by the table in `data`: every round opens with the table's codes,
 * both teams submit the table's clues, decodes and interceptions, and the reveal runs to its end.
 * Each settled round must stop at the host's continue (the last one at the tiebreak when the table
 * ends level); then the open round in `data.current` is played to `stop`. The engine's history
 * must equal the table entry for entry, team included.
 */
export function buildDecryptoRoundsTestGame(
  from: DecryptoState,
  data: DecryptoRoundsTestData,
  stop: DecryptoRoundsTestStop,
): DecryptoState {
  const rounds = data.history.blue.length;
  if (data.history.purple.length !== rounds)
    throw new Error(
      `Decrypto table has ${rounds} blue rounds but ${data.history.purple.length} purple`,
    );
  const opensRound = stop.stopAt === 'encrypt' || stop.stopAt === 'guess';
  if (opensRound !== (data.current !== null))
    throw new Error(`Decrypto table stop ${stop.stopAt} does not fit its open round`);
  let state = driveDecryptoTestCommand(startDecryptoTestGame(from), {
    type: 'decrypto.teams.confirm',
  });
  for (let index = 0; index < rounds; index += 1) {
    const blue = data.history.blue[index]!;
    const purple = data.history.purple[index]!;
    if (blue.round !== index + 1 || purple.round !== index + 1)
      throw new Error(`Decrypto table entry ${index} is not round ${index + 1}`);
    if (blue.team !== 'blue' || purple.team !== 'purple')
      throw new Error(`Decrypto table round ${index + 1} mixes up the teams`);
    state = replayDecryptoTestRound(state, data.keywords, blue, purple);
    const isLast = index === rounds - 1;
    if (isLast && stop.stopAt === 'reveal') break;
    state = advanceRevealToCompletion(state);
    const expectedStep = isLast && !opensRound ? stop.stopAt : 'continue';
    if (state.phase.kind !== 'playing' || state.phase.game.step !== expectedStep)
      throw new Error(
        `Expected round ${index + 1} to settle at ${expectedStep}, got ${
          state.phase.kind === 'playing' ? state.phase.game.step : state.phase.kind
        }`,
      );
  }
  if (data.current !== null) {
    const current = data.current;
    const codes = { blue: current.blue.code, purple: current.purple.code };
    state = openDecryptoTestRound(state, rounds + 1, codes, data.keywords);
    if (stop.stopAt === 'guess') {
      state = submitTestClues(state, current);
      const team = stop.submitDecodeFor;
      if (team !== undefined) {
        state = submitDecryptoTestAsSeat(state, decryptoTestSeat(state, team, 'decoder'), {
          type: 'decrypto.guess.submit',
          kind: 'decode',
          gameSequence: state.gameSequence,
          round: playingRound(state),
          guess: current[team].code,
        });
        if (state.phase.kind !== 'playing' || state.phase.game.step !== 'guess')
          throw new Error(`Expected ${team}'s decode to leave the guess step open`);
      }
    }
  }
  // At `reveal` the last round is answered but not yet written into the history.
  expectDecryptoTestHistory(
    state,
    stop.stopAt === 'reveal'
      ? { blue: data.history.blue.slice(0, -1), purple: data.history.purple.slice(0, -1) }
      : data.history,
  );
  return state;
}

function expectDecryptoTestHistory(
  state: DecryptoState,
  expected: DecryptoRoundsTestData['history'],
): void {
  if (state.phase.kind !== 'playing') throw new Error('Expected a playing game');
  const actual = state.phase.game.history;
  for (const team of DECRYPTO_TEAMS) {
    const left = JSON.stringify(actual[team]);
    const right = JSON.stringify(expected[team]);
    if (left !== right)
      throw new Error(
        `Decrypto ${team} history differs from the table:\n engine ${left}\n table  ${right}`,
      );
  }
}

export function buildDecryptoStateForPhase(phase: DecryptoState['phase']['kind']): DecryptoState {
  const lobby = buildDecryptoTestLobby();
  if (phase === 'lobby') return lobby;
  const teams = startDecryptoTestGame(lobby);
  if (phase === 'teams') return teams;
  const prepared = prepareDecryptoTestGame(teams);
  if (phase === 'preparing') {
    const state = driveDecryptoTestCommand(teams, { type: 'decrypto.teams.confirm' });
    if (state.phase.kind !== 'preparing') throw new Error('Expected preparation state');
    return state;
  }
  if (phase === 'playing') return prepared;
  return endDecryptoTestGame(prepared);
}

/** The unprojected room view: full state plus the derived per-team submission flags. */
export function toDecryptoTestView(state: DecryptoState): DecryptoView {
  return { ...state, submissions: getDecryptoSubmissions(state) };
}

export const DECRYPTO_REVIEW_ROUNDS: ReviewTestRounds<DecryptoState> = {
  lobby: buildDecryptoTestLobby,
  ended: () => endDecryptoTestGame(buildDecryptoTestLobby()),
  nextRound: (ended) => ({ ...ended, gameSequence: ended.gameSequence + 1 }),
};

export type { DecryptoTeam };
