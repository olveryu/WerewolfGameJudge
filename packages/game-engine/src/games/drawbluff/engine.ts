/** Authoritative Drawbluff engine; delegates persistence and delivery to the platform. */

import {
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { buildGameCompletionPayloadV2 } from '../../platform/engine/completionEffect';
import { createSeededRng, shuffleArray } from '../../platform/random';
import { resolveActingSeat } from '../../platform/room/actingSeat';
import {
  buildSettleDueEffect,
  guardPhaseExpiry,
  rejectIfPastDeadline,
} from '../../platform/room/phaseDeadline';
import { getHumanSeatMap, isRoomFull } from '../../platform/room/seating';
import { decideSettleCountdownArm, stageDeadlineAt } from '../../platform/room/settleCountdown';
import type { DrawbluffCommand } from './commands/types';
import {
  commitDrawbluff,
  DRAWBLUFF_REASONS,
  type DrawbluffDecision,
  type DrawbluffEffect,
  type DrawbluffEvent,
} from './domain/decision';
import { evolveDrawbluffState } from './domain/evolve';
import {
  advanceDrawbluffMatch,
  chooseDrawbluffWord,
  commitDrawbluffArtwork,
  createDrawbluffMatch,
  dealDrawbluffPrompts,
  type DrawbluffMatch,
  type DrawbluffMatchResult,
  isDrawbluffStageComplete,
  isDrawbluffTimedStage,
  reactToDrawbluffArtwork,
  reserveDrawbluffArtwork,
  settleDrawbluffStage,
  submitDrawbluffAnswer,
  voteDrawbluffAnswer,
} from './domain/match';
import { decideDrawbluffRoom } from './domain/seating';
import { normalizeDrawbluffState } from './state/normalize';
import {
  DRAWBLUFF_GAME_TYPE,
  DRAWBLUFF_MIN_PLAYERS,
  type DrawbluffConfig,
  drawbluffStageLimit,
  type DrawbluffState,
  isValidDrawbluffConfig,
} from './state/types';

function createInitialState(config: DrawbluffConfig, context: CreateGameContext): DrawbluffState {
  if (!isValidDrawbluffConfig(config)) throw new Error(DRAWBLUFF_REASONS.config);
  return normalizeDrawbluffState({
    gameType: DRAWBLUFF_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    phase: { kind: 'lobby' },
    phaseRevision: 0,
    config: { ...config },
    roster: {},
    gameSequence: 0,
    xpSettled: false,
    match: null,
  });
}

/** 对局结束时发结算 effect，Worker 据此发 XP 奖励；xpSettled 保证恰好一次。 */
function completionEffect(state: DrawbluffState, context: CommandContext): DrawbluffEffect | null {
  if (state.match === null || state.match.stage !== 'ended')
    throw new Error('Drawbluff completion requires a finished match');
  const history = state.match.history;
  const humans = Object.values(getHumanSeatMap(state.roster, state.config.numberOfPlayers));
  const payload = buildGameCompletionPayloadV2({
    roundId: `drawbluff:game:${state.gameSequence}`,
    completedAt: context.nowMs,
    humans,
    minimumHumanPlayers: DRAWBLUFF_MIN_PLAYERS,
    playerCount: state.config.numberOfPlayers,
    stats: humans.map(({ userId, seat }) => {
      let votesCast = 0;
      let correctGuesses = 0;
      let fooledPlayers = 0;
      let drawingGuesses = 0;
      let flowersReceived = 0;
      let eggsReceived = 0;
      let tomatoesReceived = 0;
      for (const picture of history) {
        if (picture.directSeats.includes(seat)) {
          votesCast += 1;
          correctGuesses += 1;
        }
        if (picture.artwork.artistSeat === seat) drawingGuesses += picture.directSeats.length;
        for (const vote of picture.votes) {
          const choice = picture.choices.find((option) => option.id === vote.optionId);
          if (choice === undefined)
            throw new Error('Drawbluff history has a vote without a choice');
          if (vote.seat === seat) {
            votesCast += 1;
            if (!choice.authorSeats.length) correctGuesses += 1;
          }
          if (choice.authorSeats.includes(seat)) fooledPlayers += 1;
          if (picture.artwork.artistSeat === seat && !choice.authorSeats.length)
            drawingGuesses += 1;
        }
        if (picture.artwork.artistSeat === seat) {
          for (const reaction of Object.values(picture.reactions)) {
            if (reaction === 'flower') flowersReceived += 1;
            if (reaction === 'egg') eggsReceived += 1;
            if (reaction === 'tomato') tomatoesReceived += 1;
          }
        }
      }
      return {
        userId,
        gamesPlayed: 1 as const,
        correctGuesses,
        votesCast,
        fooledPlayers,
        drawingGuesses,
        flowersReceived,
        eggsReceived,
        tomatoesReceived,
      };
    }),
  });
  if (payload === null) return null;
  return {
    type: 'drawbluff.game.completed',
    payload,
  };
}

/** Host starts the game (or restarts from ended) without a deadline. */
function startGame(state: DrawbluffState, context: CommandContext): DrawbluffDecision {
  const hostRejection = requireHost<DrawbluffEvent, DrawbluffEffect>(
    context,
    state.hostUserId,
    DRAWBLUFF_REASONS.notHostStart,
  );
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'lobby' && state.phase.kind !== 'ended')
    return reject(DRAWBLUFF_REASONS.phase);
  if (!isRoomFull(state.roster, state.config.numberOfPlayers))
    return reject(DRAWBLUFF_REASONS.full);
  const gameSequence = state.gameSequence + 1;
  const match = createDrawbluffMatch(
    Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat),
    state.config.rounds,
  );
  return commitDrawbluff(
    [{ type: 'drawbluff.game.started', deadlineAt: null, gameSequence, match }],
    [{ type: 'drawbluff.words.deal', payload: { gameSequence, round: 1 } }],
  );
}

/** Reset the current game without settlement, preserving seats and configuration. */
function restartGame(
  state: DrawbluffState,
  command: Extract<DrawbluffCommand, { type: 'drawbluff.game.restart' }>,
  context: CommandContext,
): DrawbluffDecision {
  const hostRejection = requireHost<DrawbluffEvent, DrawbluffEffect>(
    context,
    state.hostUserId,
    DRAWBLUFF_REASONS.notHostRestart,
  );
  if (hostRejection !== null) return hostRejection;
  if (
    state.phase.kind === 'lobby' ||
    state.gameSequence !== command.gameSequence ||
    (state.phase.kind === 'ended') !== command.wasEnded
  )
    return reject(DRAWBLUFF_REASONS.phase);
  return commitDrawbluff([{ type: 'drawbluff.game.returnedToLobby' }]);
}

/**
 * Finalize only after every drawing has been revealed and advanced.
 */
export function endDrawbluffGame(
  state: DrawbluffState,
  context: CommandContext,
): DrawbluffDecision {
  if (state.phase.kind !== 'playing' || state.match?.stage !== 'ended')
    return reject(DRAWBLUFF_REASONS.phase);
  const events: readonly DrawbluffEvent[] = [{ type: 'drawbluff.game.ended', match: state.match }];
  const ended = events.reduce(evolveDrawbluffState, state);
  const effect = state.xpSettled ? null : completionEffect(ended, context);
  return commitDrawbluff(events, effect === null ? [] : [effect]);
}

function updateMatch(result: DrawbluffMatchResult): DrawbluffDecision {
  return result.kind === 'rejected'
    ? reject(result.reason)
    : commitDrawbluff([{ type: 'drawbluff.game.updated', match: result.match }]);
}

function enterStage(
  state: DrawbluffState,
  context: CommandContext,
  result: DrawbluffMatchResult,
  effects: DrawbluffEffect[] = [],
): DrawbluffDecision {
  if (result.kind === 'rejected') return reject(result.reason);
  const { match } = result;
  if (match.collecting) return updateMatch(result);
  if (match.stage === 'ended') return endDrawbluffGame({ ...state, match }, context);
  if (match.stage === 'waitingWords')
    effects.push({
      type: 'drawbluff.words.deal',
      payload: { gameSequence: state.gameSequence, round: match.round },
    });
  const deadlineAt = stageDeadlineAt(drawbluffStageLimit(state.config, match.stage), context.nowMs);
  return commitStage(match, state.gameSequence, deadlineAt, effects);
}

function commitStage(
  match: DrawbluffMatch,
  gameSequence: number,
  newDeadline: number | null,
  effects: DrawbluffEffect[],
): DrawbluffDecision {
  if (newDeadline !== null) {
    const phase = match.stage;
    if (phase !== 'wordSelect' && !isDrawbluffTimedStage(phase))
      throw new Error('Unexpected Drawbluff deadline');
    effects.push(
      buildSettleDueEffect(DRAWBLUFF_GAME_TYPE, {
        gameSequence,
        phase,
        stepIndex: match.pictureIndex,
        round: match.round,
        deadlineAt: newDeadline,
      }),
    );
  }
  return commitDrawbluff(
    [
      {
        type: 'drawbluff.game.updated',
        match: newDeadline === null ? match : { ...match, deadlineAt: newDeadline },
      },
    ],
    effects,
  );
}

function prepareVote(
  state: DrawbluffState,
  context: CommandContext,
  previous: DrawbluffMatch,
  result: DrawbluffMatchResult,
): DrawbluffDecision {
  if (result.kind === 'rejected') return reject(result.reason);
  const { match } = result;
  if (isDrawbluffStageComplete(previous)) return updateMatch(result);
  const arm = decideSettleCountdownArm({
    complete: isDrawbluffStageComplete(match),
    armedDeadlineAt: null,
    nowMs: context.nowMs,
  });
  return commitStage(match, state.gameSequence, arm.type === 'set' ? arm.deadlineAt : null, []);
}

function receive(
  state: DrawbluffState,
  context: CommandContext,
  seat: number,
  result: DrawbluffMatchResult,
): DrawbluffDecision {
  if (result.kind === 'rejected') return reject(result.reason);
  const { match } = result;
  if (
    !match.collecting ||
    match.readySeats.includes(seat) ||
    !match.seats.includes(seat) ||
    (match.stage === 'writing' && match.artworks[match.pictureIndex]?.artistSeat === seat)
  )
    return reject(DRAWBLUFF_REASONS.phase);
  const received = { ...match, readySeats: [...match.readySeats, seat] };
  return isDrawbluffStageComplete(received)
    ? enterStage(state, context, settleDrawbluffStage(received, context.randomSeed))
    : updateMatch({ kind: 'accepted', match: received });
}

function recordWord(
  state: DrawbluffState,
  match: DrawbluffMatch,
  seat: number,
  word: string,
): DrawbluffEffect {
  return {
    type: 'drawbluff.word.recordSeen',
    payload: {
      gameSequence: state.gameSequence,
      round: match.round,
      pictureIndex: match.seats.indexOf(seat),
      word,
      participantUserIds: Object.values(
        getHumanSeatMap(state.roster, state.config.numberOfPlayers),
      ).map(({ userId }) => userId),
    },
  };
}

function expireStage(
  state: DrawbluffState,
  context: CommandContext,
  match: DrawbluffMatch,
): DrawbluffDecision {
  if (match.stage !== 'wordSelect')
    return enterStage(state, context, settleDrawbluffStage(match, context.randomSeed));
  const effects: DrawbluffEffect[] = [];
  let current = match;
  for (const choice of match.wordChoices) {
    if (choice.selected !== null) continue;
    const [word] = shuffleArray(
      [...choice.options],
      createSeededRng(`${context.randomSeed}:drawbluff-word:${match.round}:${choice.seat}`),
    );
    if (!word) throw new Error('Missing Drawbluff candidate');
    const result = chooseDrawbluffWord(current, choice.seat, word);
    if (result.kind === 'rejected') throw new Error(result.reason);
    current = result.match;
    effects.push(recordWord(state, match, choice.seat, word));
  }
  return enterStage(state, context, { kind: 'accepted', match: current }, effects);
}

function decideTask(
  state: DrawbluffState,
  context: CommandContext,
  command: Extract<DrawbluffCommand, { stage: 'writing' | 'drawing' }>,
): DrawbluffDecision {
  const match = currentMatch(state, command.gameSequence, command.round, command.pictureIndex);
  if (!match || command.stage !== match.stage) return reject(DRAWBLUFF_REASONS.stale);
  if (command.type === 'drawbluff.task.skip') {
    const denied = requireHost<DrawbluffEvent, DrawbluffEffect>(context, state.hostUserId);
    return denied ?? receive(state, context, command.seat, { kind: 'accepted', match });
  }
  const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (actor.kind === 'rejected') return reject(actor.reason);
  const seat = actor.value;
  if (command.type === 'drawbluff.task.empty')
    return receive(state, context, seat, { kind: 'accepted', match });
  if (
    match.collecting ||
    isDrawbluffStageComplete(match) ||
    match.readySeats.includes(seat) === command.ready ||
    (match.stage === 'writing' && match.artworks[match.pictureIndex]?.artistSeat === seat)
  )
    return reject(DRAWBLUFF_REASONS.phase);
  if (match.deadlineAt !== null && context.nowMs >= match.deadlineAt)
    return reject(DRAWBLUFF_REASONS.deadline);
  const readySeats = command.ready
    ? [...match.readySeats, seat]
    : match.readySeats.filter((value) => value !== seat);
  const prepared = { ...match, readySeats };
  return updateMatch(
    isDrawbluffStageComplete(prepared)
      ? settleDrawbluffStage(prepared, context.randomSeed)
      : { kind: 'accepted', match: prepared },
  );
}

function currentMatch(
  state: DrawbluffState,
  gameSequence: number,
  round: number,
  pictureIndex?: number,
): DrawbluffMatch | null {
  const match = state.match;
  if (
    state.phase.kind !== 'playing' ||
    match === null ||
    state.gameSequence !== gameSequence ||
    match.round !== round ||
    (pictureIndex !== undefined && match.pictureIndex !== pictureIndex)
  )
    return null;
  return match;
}

function decideCommand(
  state: DrawbluffState,
  command: DrawbluffCommand,
  context: CommandContext,
): DrawbluffDecision {
  switch (command.type) {
    case 'drawbluff.task.ready':
    case 'drawbluff.task.empty':
    case 'drawbluff.task.skip':
      return decideTask(state, context, command);
    case 'drawbluff.phase.settleExpired': {
      const match = state.match;
      if (match === null || state.phase.kind !== 'playing') return reject(DRAWBLUFF_REASONS.phase);
      return guardPhaseExpiry<DrawbluffEvent, DrawbluffEffect>(context, {
        actorChannel: 'system',
        deadlineAt: match.deadlineAt,
        notExpiredReason: DRAWBLUFF_REASONS.deadline,
        dispatch: () => expireStage(state, context, match),
      });
    }
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'drawbluff.config.update':
      return decideDrawbluffRoom(state, command, context);
    case 'drawbluff.game.begin':
      return startGame(state, context);
    case 'drawbluff.game.restart':
      return restartGame(state, command, context);
    case 'drawbluff.words.dealt': {
      if (context.actor.kind !== 'system') return reject(DRAWBLUFF_REASONS.phase);
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const previouslyUsed = new Set([
        ...match.history.map((picture) => picture.artwork.prompt),
        ...match.skippedPrompts,
      ]);
      if (command.prompts.some((prompt) => previouslyUsed.has(prompt)))
        throw new Error('Drawbluff word deal repeated a previously used prompt');
      return enterStage(state, context, dealDrawbluffPrompts(match, command.prompts));
    }
    case 'drawbluff.words.failed': {
      if (context.actor.kind !== 'system') return reject(DRAWBLUFF_REASONS.phase);
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      if (match.stage !== 'waitingWords') return reject(DRAWBLUFF_REASONS.phase);
      return updateMatch({
        kind: 'accepted',
        match: { ...match, stage: 'wordError', wordError: command.reason },
      });
    }
    case 'drawbluff.word.choose': {
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      if (match.deadlineAt !== null && context.nowMs >= match.deadlineAt)
        return reject(DRAWBLUFF_REASONS.deadline);
      const result = chooseDrawbluffWord(match, actor.value, command.word);
      if (result.kind === 'rejected') return updateMatch(result);
      const effects = [recordWord(state, match, actor.value, command.word)];
      return result.match.stage === 'wordSelect'
        ? commitStage(result.match, state.gameSequence, null, effects)
        : enterStage(state, context, result, effects);
    }
    case 'drawbluff.drawing.committed': {
      if (context.actor.kind !== 'system') return reject(DRAWBLUFF_REASONS.phase);
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      return receive(
        state,
        context,
        command.seat,
        commitDrawbluffArtwork(match, command.seat, command.media),
      );
    }
    case 'drawbluff.drawing.reserve': {
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      if (!match.collecting || match.readySeats.includes(actor.value))
        return reject(DRAWBLUFF_REASONS.phase);
      return (
        rejectIfPastDeadline<DrawbluffEvent, DrawbluffEffect>(
          match.deadlineAt,
          context.nowMs,
          DRAWBLUFF_REASONS.deadline,
        ) ??
        updateMatch(
          reserveDrawbluffArtwork(
            match,
            actor.value,
            `drawbluff-submission:${context.randomSeed}`,
            `drawbluff-entry:${context.randomSeed}`,
          ),
        )
      );
    }
    case 'drawbluff.answer.submit':
    case 'drawbluff.vote.submit':
    case 'drawbluff.reaction.submit': {
      const match = currentMatch(state, command.gameSequence, command.round, command.pictureIndex);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
      if (command.type === 'drawbluff.reaction.submit')
        return updateMatch(reactToDrawbluffArtwork(match, actor.value, command.reaction));
      if (command.type === 'drawbluff.answer.submit')
        return receive(
          state,
          context,
          actor.value,
          submitDrawbluffAnswer(match, actor.value, command.text),
        );
      return (
        rejectIfPastDeadline<DrawbluffEvent, DrawbluffEffect>(
          match.deadlineAt,
          context.nowMs,
          DRAWBLUFF_REASONS.deadline,
        ) ??
        prepareVote(
          state,
          context,
          match,
          voteDrawbluffAnswer(match, actor.value, command.optionId),
        )
      );
    }
    case 'drawbluff.picture.advance': {
      const hostRejection = requireHost<DrawbluffEvent, DrawbluffEffect>(context, state.hostUserId);
      if (hostRejection !== null) return hostRejection;
      const match = currentMatch(state, command.gameSequence, command.round, command.pictureIndex);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      return enterStage(state, context, advanceDrawbluffMatch(match));
    }
    default:
      return reject(DRAWBLUFF_REASONS.phase);
  }
}

/** Decides public and worker-internal commands against the authoritative state. */
export function decideDrawbluffCommand(
  state: DrawbluffState,
  command: DrawbluffCommand,
  context: CommandContext,
): DrawbluffDecision {
  return decideCommand(state, command, context);
}

/** Projects domain phases into the shared room lifecycle. */
export function getDrawbluffLifecycle(state: DrawbluffState): CommonGameLifecycle {
  return state.phase.kind === 'lobby'
    ? 'setup'
    : state.phase.kind === 'ended'
      ? 'ended'
      : 'ongoing';
}

export const drawbluffEngine = {
  gameType: DRAWBLUFF_GAME_TYPE,
  capabilities: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: true,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  createInitialState,
  decide: decideDrawbluffCommand,
  evolve: evolveDrawbluffState,
  normalize: normalizeDrawbluffState,
  getLifecycle: getDrawbluffLifecycle,
} satisfies GameEngineDefinition<
  typeof DRAWBLUFF_GAME_TYPE,
  DrawbluffState,
  DrawbluffConfig,
  DrawbluffCommand,
  DrawbluffEvent,
  DrawbluffEffect
>;
