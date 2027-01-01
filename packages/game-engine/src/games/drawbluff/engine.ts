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
        for (const vote of picture.votes) {
          const choice = picture.choices.find((option) => option.id === vote.optionId);
          if (choice === undefined)
            throw new Error('Drawbluff history has a vote without a choice');
          if (vote.seat === seat) {
            votesCast += 1;
            if (choice.authorSeat === null) correctGuesses += 1;
          }
          if (choice.authorSeat === seat) fooledPlayers += 1;
          if (picture.artwork.artistSeat === seat && choice.authorSeat === null)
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
  if (match.stage === 'ended') return endDrawbluffGame({ ...state, match }, context);
  if (match.stage === 'waitingWords')
    effects.push({
      type: 'drawbluff.words.deal',
      payload: { gameSequence: state.gameSequence, round: match.round },
    });
  const deadlineAt = isDrawbluffTimedStage(match.stage)
    ? stageDeadlineAt(state.config.stageLimitSeconds, context.nowMs)
    : null;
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
    if (!isDrawbluffTimedStage(phase)) throw new Error('Unexpected Drawbluff deadline');
    effects.push(
      buildSettleDueEffect(DRAWBLUFF_GAME_TYPE, {
        gameSequence,
        phase,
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

function submit(
  result: DrawbluffMatchResult,
  gameSequence: number,
  nowMs: number,
  replacedKey?: string,
): DrawbluffDecision {
  if (result.kind === 'rejected') return reject(result.reason);
  const { match } = result;
  if (!isDrawbluffTimedStage(match.stage)) throw new Error('Unexpected Drawbluff submission stage');
  const arm = decideSettleCountdownArm({
    complete: isDrawbluffStageComplete(match),
    armedDeadlineAt: match.deadlineAt,
    nowMs,
  });
  const effects: DrawbluffEffect[] = [];
  if (replacedKey !== undefined)
    effects.push({ type: 'drawbluff.drawing.discard', payload: { objectKey: replacedKey } });
  return commitStage(match, gameSequence, arm.type === 'set' ? arm.deadlineAt : null, effects);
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
    case 'drawbluff.phase.settleExpired': {
      const match = state.match;
      if (match === null || state.phase.kind !== 'playing') return reject(DRAWBLUFF_REASONS.phase);
      return guardPhaseExpiry<DrawbluffEvent, DrawbluffEffect>(context, {
        actorChannel: 'system',
        deadlineAt: match.deadlineAt,
        notExpiredReason: DRAWBLUFF_REASONS.deadline,
        dispatch: () => enterStage(state, context, settleDrawbluffStage(match, context.randomSeed)),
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
      return updateMatch(dealDrawbluffPrompts(match, command.prompts));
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
      const result = chooseDrawbluffWord(match, actor.value, command.word);
      if (result.kind === 'rejected') return updateMatch(result);
      const pictureIndex = match.seats.indexOf(actor.value);
      if (pictureIndex < 0) throw new Error('Drawbluff selected word has no seat');
      return enterStage(state, context, result, [
        {
          type: 'drawbluff.word.recordSeen',
          payload: {
            gameSequence: state.gameSequence,
            round: match.round,
            pictureIndex,
            word: command.word,
            participantUserIds: Object.values(
              getHumanSeatMap(state.roster, state.config.numberOfPlayers),
            ).map(({ userId }) => userId),
          },
        },
      ]);
    }
    case 'drawbluff.drawing.committed': {
      if (context.actor.kind !== 'system') return reject(DRAWBLUFF_REASONS.phase);
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const previous = match.artworks.find((item) => item.artistSeat === command.seat)?.media;
      return (
        rejectIfPastDeadline<DrawbluffEvent, DrawbluffEffect>(
          match.deadlineAt,
          context.nowMs,
          DRAWBLUFF_REASONS.deadline,
        ) ??
        submit(
          commitDrawbluffArtwork(match, command.seat, command.media),
          state.gameSequence,
          context.nowMs,
          previous?.objectKey,
        )
      );
    }
    case 'drawbluff.drawing.reserve': {
      const match = currentMatch(state, command.gameSequence, command.round);
      if (match === null) return reject(DRAWBLUFF_REASONS.stale);
      const actor = resolveActingSeat(state, state.config.numberOfPlayers, context);
      if (actor.kind === 'rejected') return reject(actor.reason);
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
      return (
        rejectIfPastDeadline<DrawbluffEvent, DrawbluffEffect>(
          match.deadlineAt,
          context.nowMs,
          DRAWBLUFF_REASONS.deadline,
        ) ??
        submit(
          command.type === 'drawbluff.answer.submit'
            ? submitDrawbluffAnswer(match, actor.value, command.text)
            : voteDrawbluffAnswer(match, actor.value, command.optionId),
          state.gameSequence,
          context.nowMs,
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
