/** Forehead semantic invariants; invalid persisted or evolved states fail explicitly. */

import {
  assertStateIdentity,
  createStateInvariant,
  type StateInvariant,
} from '../../../platform/protocol/stateInvariant';
import type { RoomHumanSeat } from '../../../platform/room/roster';
import { isBotOccupant } from '../../../platform/room/seating';
import { isForeheadThemeCard, isSameForeheadThemes } from '../domain/cards';
import { findForeheadHostPlayer, getForeheadCandidatePanel } from '../domain/panel';
import { getForeheadSeatStatus } from '../domain/progress';
import { isForeheadTestGame, rankForeheadPenalty } from '../domain/result';
import {
  countForeheadTurnsBegun,
  getForeheadCurrentSeat,
  requireForeheadPlayer,
} from '../domain/turn';
import {
  FOREHEAD_CANDIDATE_COUNT,
  FOREHEAD_DISTRACTOR_COUNT,
  type ForeheadMatch,
  type ForeheadPlayer,
  type ForeheadResult,
  type ForeheadState,
  isValidForeheadConfig,
} from './types';

const invariant: StateInvariant = createStateInvariant('Forehead');

function isUnique(values: readonly unknown[]): boolean {
  return new Set(values).size === values.length;
}

function isAscending(seats: readonly number[]): boolean {
  return seats.every((seat, index) => index === 0 || seat > seats[index - 1]!);
}

/** The frozen table covers every configured seat once, by ascending seat. */
function assertParticipants(
  participants: readonly {
    readonly seat: number;
    readonly userId: string | null;
    readonly profile: ForeheadPlayer['profile'];
    readonly askCount: number;
    readonly solvedLap: number | null;
  }[],
  state: ForeheadState,
): void {
  const count = state.config.numberOfPlayers;
  invariant(
    participants.length === count && participants.every(({ seat }, index) => seat === index),
    'frozen seats',
  );
  invariant(
    isUnique(participants.flatMap(({ userId }) => (userId === null ? [] : [userId]))),
    'frozen users',
  );
  invariant(
    participants.every(({ userId, profile }) => (userId === null) === (profile === null)),
    'frozen profiles',
  );
  // A seat begins one turn in every lap until it solves, and asks at most once in each of them.
  invariant(
    participants.every(({ askCount, solvedLap }) => solvedLap === null || askCount <= solvedLap),
    'questions of a solved seat',
  );
}

/** Every pair of hands shares the same distractors and differs in the two answers. */
function assertDeal(match: ForeheadMatch): void {
  const answers = match.players.map((player) => player.answerId);
  invariant(isUnique(answers), 'unique answers');
  const answerSet = new Set(answers);
  const distractors = new Set(
    match.players[0]!.candidateIds.filter((cardId) => !answerSet.has(cardId)),
  );
  invariant(distractors.size === FOREHEAD_DISTRACTOR_COUNT, 'distractor count');
  for (const player of match.players) {
    invariant(
      player.candidateIds.length === FOREHEAD_CANDIDATE_COUNT && isUnique(player.candidateIds),
      'candidate cards',
    );
    invariant(
      player.candidateIds.every(
        (cardId) => cardId === player.answerId || distractors.has(cardId),
      ) && player.candidateIds.includes(player.answerId),
      'shared distractors',
    );
    invariant(
      player.candidateIds.every((cardId) => isForeheadThemeCard(match.themes, cardId)),
      'theme cards',
    );
  }
}

function assertMatch(match: ForeheadMatch, state: ForeheadState): void {
  assertParticipants(match.players, state);
  invariant(isSameForeheadThemes(match.themes, state.config.themes), 'frozen themes');
  assertDeal(match);
  const hostPlayer = findForeheadHostPlayer(match, state.hostUserId);
  for (const player of match.players) {
    const panel = getForeheadCandidatePanel(player, hostPlayer);
    invariant(
      isUnique([...player.wrongIds, ...player.excludedIds]) &&
        !player.wrongIds.includes(player.answerId) &&
        player.wrongIds.every((cardId) => panel.includes(cardId)) &&
        player.excludedIds.every((cardId) => panel.includes(cardId)),
      'marked cards',
    );
    // A guessed card leaves the marks, right or wrong.
    invariant(
      player.solvedLap === null || !player.excludedIds.includes(player.answerId),
      'solved card is not crossed out',
    );
    invariant(
      player.solvedLap === null || player.solvedLap <= countForeheadTurnsBegun(match, player.seat),
      'solved lap',
    );
    const occupant = state.roster[player.seat] ?? null;
    if (player.isRemoved) {
      invariant(occupant === null, 'removed seat stays empty');
      continue;
    }
    invariant(
      occupant !== null &&
        (isBotOccupant(occupant) ? player.userId === null : occupant.userId === player.userId),
      'participant keeps the seat',
    );
  }
  const seats = match.order.toSorted((left, right) => left - right);
  const first = match.order.indexOf(0);
  invariant(
    seats.length === match.players.length &&
      seats.every((seat, index) => seat === match.players[index]?.seat) &&
      isAscending([...match.order.slice(first), ...match.order.slice(0, first)]),
    'turn ring',
  );
  invariant(match.cursor < match.order.length, 'cursor');
  // A turn enters at most one new lap.
  invariant(match.lap <= match.turnSequence, 'lap');
  const current = requireForeheadPlayer(match, getForeheadCurrentSeat(match));
  invariant(getForeheadSeatStatus(current) === 'active', 'acting seat');
  invariant(
    match.players.every((player) => {
      const begun = countForeheadTurnsBegun(match, player.seat);
      // The acting seat has not asked in the turn whose question it is still to settle.
      const settled = player === current && match.step === 'ask' ? begun - 1 : begun;
      return player.askCount <= settled;
    }),
    'one question a turn',
  );
}

function assertResult(result: ForeheadResult, state: ForeheadState): void {
  assertParticipants(result.rows, state);
  invariant(isSameForeheadThemes(result.themes, state.config.themes), 'result themes');
  invariant(result.endedAt >= result.startedAt, 'result time');
  invariant(
    isUnique(result.rows.map((row) => row.cardId)) &&
      result.rows.every((row) => isForeheadThemeCard(result.themes, row.cardId)),
    'result cards',
  );
  const solved = result.rows.filter((row) => getForeheadSeatStatus(row) === 'solved');
  invariant(solved.length > 0, 'result has a solver');
  invariant(
    result.rows.every((row) => {
      const status = getForeheadSeatStatus(row);
      if (status === 'active') return false;
      return row.rank === (status === 'solved' ? rankForeheadPenalty(row, solved) : null);
    }),
    'result ranks',
  );
  invariant(
    isForeheadTestGame(result.rows) ||
      result.rows.every((row) => row.wrongCount <= FOREHEAD_DISTRACTOR_COUNT),
    'result wrong count',
  );
}

/** Validates authoritative state without repairing or dropping submitted content. */
export function normalizeForeheadState(state: ForeheadState): ForeheadState {
  assertStateIdentity(state, 'forehead', 'Forehead');
  invariant(isValidForeheadConfig(state.config), 'configuration');
  const count = state.config.numberOfPlayers;
  const isSeat = (seat: number) => Number.isSafeInteger(seat) && seat >= 0 && seat < count;
  invariant(
    Number.isSafeInteger(state.phaseRevision) && state.phaseRevision >= 0,
    'phase revision',
  );
  invariant(Number.isSafeInteger(state.gameSequence) && state.gameSequence >= 0, 'game sequence');
  const entries = Object.entries(state.roster);
  invariant(
    entries.every(
      ([seat, occupant]) =>
        occupant != null &&
        isSeat(Number(seat)) &&
        occupant.seat === Number(seat) &&
        (isBotOccupant(occupant) || occupant.profile.displayName.trim().length > 0),
    ),
    'roster seats',
  );
  const users = entries.filter(
    (entry): entry is [string, RoomHumanSeat] => entry[1] != null && !isBotOccupant(entry[1]),
  );
  invariant(isUnique(users.map(([, occupant]) => occupant.userId)), 'duplicate user');
  invariant(state.xpSettled === (state.phase.kind === 'ended'), 'ended settles exactly once');
  if (state.phase.kind === 'lobby') return state;
  invariant(state.gameSequence > 0, 'started game sequence');
  if (state.phase.kind === 'playing') assertMatch(state.phase.match, state);
  else assertResult(state.phase.result, state);
  return state;
}
