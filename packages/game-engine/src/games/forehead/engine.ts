/** Authoritative Forehead engine; delegates persistence and delivery to the platform. */

import {
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { REASON_SEAT_EMPTY } from '../../platform/protocol/reasons';
import { secureRng } from '../../platform/random';
import { resolveActingSeat } from '../../platform/room/actingSeat';
import { isBotOccupant, isRoomFull } from '../../platform/room/seating';
import type {
  ForeheadBeginCommand,
  ForeheadCommand,
  ForeheadMarksCommand,
  ForeheadRemoveCommand,
  ForeheadRestartCommand,
  ForeheadSkipCommand,
  ForeheadTurnCommand,
} from './commands/types';
import { type ForeheadCard, mixForeheadDecks } from './domain/cards';
import { buildForeheadCompletion } from './domain/completion';
import { dealForeheadMatch } from './domain/deal';
import {
  commitForehead,
  FOREHEAD_REASONS,
  type ForeheadDecision,
  type ForeheadEffect,
  type ForeheadEvent,
} from './domain/decision';
import { evolveForeheadState } from './domain/evolve';
import { findForeheadHostPlayer, getForeheadCandidatePanel } from './domain/panel';
import { getForeheadSeatStatus } from './domain/progress';
import { buildForeheadResult } from './domain/result';
import { decideForeheadRoom } from './domain/seating';
import { findNextForeheadTurn, getForeheadCurrentSeat, requireForeheadPlayer } from './domain/turn';
import { normalizeForeheadState } from './state/normalize';
import {
  FOREHEAD_GAME_TYPE,
  type ForeheadConfig,
  type ForeheadState,
  isValidForeheadConfig,
} from './state/types';

function createInitialState(config: ForeheadConfig, context: CreateGameContext): ForeheadState {
  if (!isValidForeheadConfig(config)) throw new Error(FOREHEAD_REASONS.config);
  return normalizeForeheadState({
    gameType: FOREHEAD_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    config: { ...config },
    roster: {},
    gameSequence: 0,
    phase: { kind: 'lobby', endedWithoutSolver: false },
    phaseRevision: 0,
    xpSettled: false,
  });
}

/**
 * Host deals the one hand of a new game from the room's packs and opens the first turn.
 * @param deck The cards to deal from; the room's packs mixed as one when omitted.
 */
export function startForeheadGame(
  state: ForeheadState,
  { gameSequence, expectedThemes }: Pick<ForeheadBeginCommand, 'gameSequence' | 'expectedThemes'>,
  context: CommandContext,
  deck?: readonly ForeheadCard[],
): ForeheadDecision {
  const denied = requireHost<ForeheadEvent, ForeheadEffect>(context, state.hostUserId);
  if (denied !== null) return denied;
  if (state.phase.kind !== 'lobby' || gameSequence !== state.gameSequence) {
    return reject(FOREHEAD_REASONS.phase);
  }
  if (!isRoomFull(state.roster, state.config.numberOfPlayers)) return reject(FOREHEAD_REASONS.full);
  const { themes } = state.config;
  if (
    themes.length !== expectedThemes.length ||
    themes.some((theme, index) => theme !== expectedThemes[index])
  ) {
    return reject(FOREHEAD_REASONS.themesChanged);
  }
  const match = dealForeheadMatch({
    themes,
    deck: deck ?? mixForeheadDecks(themes),
    occupants: Object.values(state.roster)
      .filter((occupant) => occupant != null)
      .toSorted((left, right) => left.seat - right.seat),
    rng: secureRng,
    startedAt: context.nowMs,
  });
  if (match === null) return reject(FOREHEAD_REASONS.deck);
  return commitForehead([
    { type: 'forehead.game.started', gameSequence: state.gameSequence + 1, match },
  ]);
}

/**
 * Commits one accepted action and what follows from it: the next turn when the acting turn is
 * over, the frozen result once nobody is guessing any more, or the lobby when nobody ever guessed.
 */
function commitAction(
  state: ForeheadState,
  action: readonly ForeheadEvent[],
  endsTurn: boolean,
  context: CommandContext,
): ForeheadDecision {
  const next = action.reduce(evolveForeheadState, state);
  if (next.phase.kind !== 'playing') {
    throw new Error(`[FAIL-FAST] Forehead action left the game in phase ${next.phase.kind}`);
  }
  const { match } = next.phase;
  const statuses = match.players.map(getForeheadSeatStatus);
  if (statuses.includes('active')) {
    return commitForehead(
      endsTurn
        ? [...action, { type: 'forehead.turn.advanced', ...findNextForeheadTurn(match) }]
        : action,
    );
  }
  if (!statuses.includes('solved')) {
    return commitForehead([
      ...action,
      { type: 'forehead.game.returnedToLobby', endedWithoutSolver: true },
    ]);
  }
  const result = buildForeheadResult(match, context.nowMs);
  const completion = buildForeheadCompletion(result, state.gameSequence);
  return commitForehead(
    [...action, { type: 'forehead.game.ended', result }],
    completion === null ? [] : [completion],
  );
}

/** The acting seat answers the step its turn stands at, in the exact turn the command was meant for. */
function takeTurn(
  state: ForeheadState,
  command: ForeheadTurnCommand,
  context: CommandContext,
): ForeheadDecision {
  const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (actor.kind === 'rejected') return reject(actor.reason);
  if (
    state.phase.kind !== 'playing' ||
    command.gameSequence !== state.gameSequence ||
    command.turnSequence !== state.phase.match.turnSequence
  ) {
    return reject(FOREHEAD_REASONS.turn);
  }
  const { match } = state.phase;
  const seat = getForeheadCurrentSeat(match);
  if (actor.value !== seat) return reject(FOREHEAD_REASONS.notYourTurn);
  if (command.seat !== seat) return reject(FOREHEAD_REASONS.turn);
  if (command.type === 'forehead.turn.ask') {
    if (match.step !== 'ask') return reject(FOREHEAD_REASONS.turn);
    return commitForehead([{ type: 'forehead.turn.askSettled', seat, asked: command.asked }]);
  }
  if (match.step !== 'guess') return reject(FOREHEAD_REASONS.turn);
  switch (command.type) {
    case 'forehead.turn.pass':
      return commitAction(state, [], true, context);
    case 'forehead.turn.guess': {
      const { cardId } = command;
      const player = requireForeheadPlayer(match, seat);
      const panel = getForeheadCandidatePanel(
        player,
        findForeheadHostPlayer(match, state.hostUserId),
      );
      if (!panel.includes(cardId) || player.wrongIds.includes(cardId)) {
        return reject(FOREHEAD_REASONS.card);
      }
      const guess: ForeheadEvent =
        cardId === player.answerId
          ? { type: 'forehead.card.solved', seat }
          : { type: 'forehead.card.missed', seat, cardId };
      return commitAction(state, [guess], true, context);
    }
  }
}

/** Host ends the acting seat's turn; what the turn already cost stays. */
function skipTurn(
  state: ForeheadState,
  command: ForeheadSkipCommand,
  context: CommandContext,
): ForeheadDecision {
  const denied = requireHost<ForeheadEvent, ForeheadEffect>(context, state.hostUserId);
  if (denied !== null) return denied;
  if (state.phase.kind !== 'playing' || command.gameSequence !== state.gameSequence) {
    return reject(FOREHEAD_REASONS.phase);
  }
  const { match } = state.phase;
  if (
    command.turnSequence !== match.turnSequence ||
    command.seat !== getForeheadCurrentSeat(match)
  ) {
    return reject(FOREHEAD_REASONS.skipTarget);
  }
  return commitAction(state, [], true, context);
}

/**
 * A seat that is still guessing replaces the cards it crossed out, on anyone's turn. Any card it
 * may guess can be crossed out, its own included: refusing one would tell which it is. A card that
 * was guessed wrong meanwhile is locked already and drops out of the list.
 */
function setMarks(
  state: ForeheadState,
  command: ForeheadMarksCommand,
  context: CommandContext,
): ForeheadDecision {
  const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (actor.kind === 'rejected') return reject(actor.reason);
  if (
    state.phase.kind !== 'playing' ||
    command.gameSequence !== state.gameSequence ||
    command.seat !== actor.value
  ) {
    return reject(FOREHEAD_REASONS.phase);
  }
  const { match } = state.phase;
  const player = requireForeheadPlayer(match, actor.value);
  if (getForeheadSeatStatus(player) !== 'active') return reject(FOREHEAD_REASONS.finished);
  const panel = getForeheadCandidatePanel(player, findForeheadHostPlayer(match, state.hostUserId));
  const { excludedIds } = command;
  if (
    new Set(excludedIds).size !== excludedIds.length ||
    !excludedIds.every((cardId) => panel.includes(cardId))
  ) {
    return reject(FOREHEAD_REASONS.card);
  }
  const kept = excludedIds.filter((cardId) => !player.wrongIds.includes(cardId));
  const isUnchanged =
    kept.length === player.excludedIds.length &&
    kept.every((cardId, index) => cardId === player.excludedIds[index]);
  return commitForehead(
    isUnchanged ? [] : [{ type: 'forehead.marks.changed', seat: player.seat, excludedIds: kept }],
  );
}

/**
 * Host takes someone else's seat out of the running game; the occupant must still be the one the
 * host confirmed.
 */
function removePlayer(
  state: ForeheadState,
  command: ForeheadRemoveCommand,
  context: CommandContext,
): ForeheadDecision {
  const denied = requireHost<ForeheadEvent, ForeheadEffect>(context, state.hostUserId);
  if (denied !== null) return denied;
  if (state.phase.kind !== 'playing' || command.gameSequence !== state.gameSequence) {
    return reject(FOREHEAD_REASONS.phase);
  }
  const { seat } = command;
  const occupant = state.roster[seat] ?? null;
  if (occupant === null) return reject(REASON_SEAT_EMPTY);
  const userId = isBotOccupant(occupant) ? null : occupant.userId;
  if (userId !== command.expectedUserId) return reject(FOREHEAD_REASONS.removeTarget);
  if (userId === state.hostUserId) return reject(FOREHEAD_REASONS.removeSelf);
  return commitAction(
    state,
    [{ type: 'forehead.player.removed', seat }],
    seat === getForeheadCurrentSeat(state.phase.match),
    context,
  );
}

/** Reset the current game without settlement, preserving the remaining seats and settings. */
function restartGame(
  state: ForeheadState,
  command: ForeheadRestartCommand,
  context: CommandContext,
): ForeheadDecision {
  const denied = requireHost<ForeheadEvent, ForeheadEffect>(context, state.hostUserId);
  if (denied !== null) return denied;
  if (command.gameSequence !== state.gameSequence || command.expectedPhase !== state.phase.kind) {
    return reject(FOREHEAD_REASONS.phase);
  }
  return commitForehead([{ type: 'forehead.game.returnedToLobby', endedWithoutSolver: false }]);
}

/** Decides every command against the authoritative state. */
export function decideForeheadCommand(
  state: ForeheadState,
  command: ForeheadCommand,
  context: CommandContext,
): ForeheadDecision {
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'forehead.config.update':
      return decideForeheadRoom(state, command, context);
    case 'forehead.game.begin':
      return startForeheadGame(state, command, context);
    case 'forehead.turn.ask':
    case 'forehead.turn.guess':
    case 'forehead.turn.pass':
      return takeTurn(state, command, context);
    case 'forehead.turn.skip':
      return skipTurn(state, command, context);
    case 'forehead.marks.set':
      return setMarks(state, command, context);
    case 'forehead.player.remove':
      return removePlayer(state, command, context);
    case 'forehead.game.restart':
      return restartGame(state, command, context);
    default:
      return reject(FOREHEAD_REASONS.phase);
  }
}

/** Projects domain phases into the shared room lifecycle. */
export function getForeheadLifecycle(state: ForeheadState): CommonGameLifecycle {
  switch (state.phase.kind) {
    case 'lobby':
      return 'setup';
    case 'playing':
      return 'ongoing';
    case 'ended':
      return 'ended';
  }
}

export const foreheadEngine = {
  gameType: FOREHEAD_GAME_TYPE,
  capabilities: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  createInitialState,
  decide: decideForeheadCommand,
  evolve: evolveForeheadState,
  normalize: normalizeForeheadState,
  getLifecycle: getForeheadLifecycle,
} satisfies GameEngineDefinition<
  typeof FOREHEAD_GAME_TYPE,
  ForeheadState,
  ForeheadConfig,
  ForeheadCommand,
  ForeheadEvent,
  ForeheadEffect
>;
