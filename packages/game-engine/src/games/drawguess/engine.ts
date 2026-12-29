/** Authoritative DrawGuess engine; delegates persistence and delivery to the platform. */
import type { DrawingReplayReference } from '../../platform/drawing/replay';
import {
  buildGameCompletionPayloadV2,
  type CommandContext,
  type CommonGameLifecycle,
  type CreateGameContext,
  type GameEngineDefinition,
  reject,
  requireHost,
} from '../../platform/engine';
import { createSeededRng, randomPick } from '../../platform/random';
import { resolveActingSeat } from '../../platform/room/actingSeat';
import {
  buildSettleDueEffect,
  guardPhaseExpiry,
  type PhaseExpiryActorChannel,
  rejectIfPastDeadline,
} from '../../platform/room/phaseDeadline';
import { getHumanSeatMap, isRoomFull } from '../../platform/room/seating';
import type {
  DrawGuessCommand,
  DrawGuessInternalCommand,
  DrawGuessPublicCommand,
} from './commands/types';
import {
  commitDrawGuess,
  DRAWGUESS_REASONS,
  type DrawGuessDecision,
  type DrawGuessEffect,
  type DrawGuessEvent,
  resolveDrawGuessGuesser,
} from './domain/decision';
import { evolveDrawGuessState } from './domain/evolve';
import {
  computeDeadlineAfterGuess,
  computeDrawerRoundGain,
  computeGuesserScore,
  computeRevealedCount,
  computeScoringRemainingMs,
  createRevealOrder,
  isCorrectGuess,
  isValidGuessText,
} from './domain/rules';
import { decideDrawGuessRoom } from './domain/seating';
import type { DrawGuessCompletionStatsFact } from './publicStats';
import { normalizeDrawGuessState } from './state/normalize';
import {
  DRAWGUESS_DRAWING_DURATION_SECONDS,
  DRAWGUESS_GAME_TYPE,
  DRAWGUESS_GUESS_TEXT_MAX_LENGTH,
  DRAWGUESS_MAX_STROKES_PER_TURN,
  DRAWGUESS_MIN_PLAYERS,
  DRAWGUESS_REACTIONS,
  DRAWGUESS_ROUND_END_SECONDS,
  DRAWGUESS_WORD_SELECT_SECONDS,
  type DrawGuessConfig,
  type DrawGuessReaction,
  type DrawGuessState,
  type DrawGuessStroke,
  type DrawGuessWordChoice,
  getDrawGuessParticipantUserIds,
  getDrawGuessTotalTurns,
  isValidDrawGuessConfig,
} from './state/types';

function createInitialState(config: DrawGuessConfig, context: CreateGameContext): DrawGuessState {
  if (!isValidDrawGuessConfig(config)) throw new Error(DRAWGUESS_REASONS.config);
  return normalizeDrawGuessState({
    gameType: DRAWGUESS_GAME_TYPE,
    roomCode: context.roomCode,
    hostUserId: context.hostUserId,
    phase: { kind: 'lobby' },
    phaseRevision: 0,
    config: { ...config },
    roster: {},
    drawerQueue: [],
    turnIndex: 0,
    scores: {},
    usedWords: [],
    gameSequence: 0,
    turnHistory: [],
  });
}

function dealEffect(turnIndex: number): DrawGuessEffect {
  return { type: 'drawguess.words.deal', payload: { turnIndex } };
}

/** Builds completed-game facts from the state after the terminal event is applied. */
function completionEffect(
  state: DrawGuessState,
  terminalEvent: Extract<DrawGuessEvent, { readonly type: 'drawguess.game.ended' }>,
  context: CommandContext,
): DrawGuessEffect | null {
  const completedState = evolveDrawGuessState(state, terminalEvent);
  if (completedState.phase.kind !== 'ended') {
    throw new Error('DrawGuess completion requires an ended state');
  }
  const totalScores = completedState.phase.totalScores;
  const humans = Object.values(
    getHumanSeatMap(completedState.roster, completedState.config.numberOfPlayers),
  );
  const stats: DrawGuessCompletionStatsFact[] = humans.map((human) => {
    let guessAttempts = 0;
    let guessRounds = 0;
    let guessedRounds = 0;
    let guessTimeMs = 0;
    let guessTimedRounds = 0;
    let drawingRounds = 0;
    let guessedDrawingRounds = 0;
    let flowersReceived = 0;
    let eggsReceived = 0;
    let tomatoesReceived = 0;
    for (const turn of completedState.turnHistory) {
      if (turn.drawerSeat === human.seat) {
        drawingRounds += 1;
        if (turn.guessedSeats.length > 0) guessedDrawingRounds += 1;
        for (const reaction of Object.values(turn.reactionsBySeat)) {
          if (reaction === 'flower') flowersReceived += 1;
          else if (reaction === 'egg') eggsReceived += 1;
          else tomatoesReceived += 1;
        }
        continue;
      }
      guessRounds += 1;
      if (turn.guessedSeats.includes(human.seat)) guessedRounds += 1;
      const attempts = turn.guessAttemptsBySeat[human.seat];
      if (attempts !== undefined) guessAttempts += attempts;
      const elapsedMs = turn.guessTimeMsBySeat[human.seat];
      if (elapsedMs !== undefined) {
        guessTimeMs += elapsedMs;
        guessTimedRounds += 1;
      }
    }
    const totalScore = totalScores[human.seat];
    if (totalScore === undefined) {
      throw new Error(`Missing final score for seat ${human.seat}`);
    }
    return {
      userId: human.userId,
      gamesPlayed: 1,
      guessAttempts,
      guessRounds,
      guessedRounds,
      guessTimeMs,
      guessTimedRounds,
      drawingRounds,
      guessedDrawingRounds,
      totalScore,
      flowersReceived,
      eggsReceived,
      tomatoesReceived,
    };
  });
  const payload = buildGameCompletionPayloadV2({
    roundId: `drawguess:game:${completedState.gameSequence}`,
    completedAt: context.nowMs,
    humans,
    minimumHumanPlayers: DRAWGUESS_MIN_PLAYERS,
    playerCount: completedState.config.numberOfPlayers,
    result: ({ totalScore }) => ({
      score: totalScore,
      details: { rank: 1 + stats.filter((fact) => fact.totalScore > totalScore).length },
    }),
    stats,
  });
  if (payload === null) return null;
  return {
    type: 'drawguess.game.completed',
    payload,
  };
}

/** Host starts a prepared game: build the drawer queue and deal words. */
function startGame(state: DrawGuessState, context: CommandContext): DrawGuessDecision {
  const hostRejection = requireHost<DrawGuessEvent, DrawGuessEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  if (state.phase.kind !== 'lobby') return reject(DRAWGUESS_REASONS.phase);
  if (!isRoomFull(state.roster, state.config.numberOfPlayers))
    return reject(DRAWGUESS_REASONS.full);
  const drawerQueue = Array.from({ length: state.config.numberOfPlayers }, (_, seat) => seat);
  const drawerSeat = drawerQueue[0];
  if (drawerSeat === undefined) return reject(DRAWGUESS_REASONS.config);
  return commitDrawGuess(
    [{ type: 'drawguess.game.started', drawerQueue, drawerSeat }],
    [dealEffect(0)],
  );
}

function checkRevision(
  state: DrawGuessState,
  phaseRevision: number,
  turnIndex: number,
): DrawGuessDecision | null {
  if (phaseRevision !== state.phaseRevision || turnIndex !== state.turnIndex)
    return reject(DRAWGUESS_REASONS.stale);
  return null;
}

function checkDrawingDeadline(
  state: DrawGuessState,
  context: CommandContext,
): DrawGuessDecision | null {
  if (state.phase.kind !== 'drawing') return reject(DRAWGUESS_REASONS.phase);
  return rejectIfPastDeadline<DrawGuessEvent, DrawGuessEffect>(
    state.phase.deadlineAt,
    context.nowMs,
    DRAWGUESS_REASONS.expired,
  );
}

/** Applies dealt word choices (Worker D1 selection) to the waiting wordSelect phase. */
function settleDueEffect(
  state: DrawGuessState,
  phaseRevision: number,
  deadlineAt: number,
): DrawGuessEffect {
  return buildSettleDueEffect(DRAWGUESS_GAME_TYPE, {
    gameSequence: state.gameSequence,
    phaseRevision,
    turnIndex: state.turnIndex,
    deadlineAt,
  });
}

/** One outstanding hint at most. The round deadline remains independently armed. */
function nextHintAt(
  state: DrawGuessState,
  start: number,
  length: number,
  count: number,
  end: number,
) {
  const next = start + (count + 1) * state.config.hintRevealIntervalSeconds * 1000;
  return count + 1 < length && next < end ? next : null;
}

export function drawGuessHintDeadline(state: DrawGuessState): number | null {
  const phase = state.phase;
  return phase.kind === 'drawing'
    ? nextHintAt(
        state,
        phase.phaseStartAt,
        phase.word.length,
        phase.revealedCount,
        phase.deadlineAt,
      )
    : null;
}

function hintEffects(
  state: DrawGuessState,
  phaseRevision: number,
  deadlineAt: number | null,
): DrawGuessEffect[] {
  return deadlineAt === null
    ? []
    : [
        {
          type: 'drawguess.hint.due',
          payload: {
            gameSequence: state.gameSequence,
            turnIndex: state.turnIndex,
            phaseRevision,
            deadlineAt,
          },
        },
      ];
}

function revealHint(state: DrawGuessState, context: CommandContext): DrawGuessDecision {
  const phase = state.phase;
  if (phase.kind !== 'drawing' || context.nowMs >= phase.deadlineAt)
    return reject(DRAWGUESS_REASONS.phase);
  return guardPhaseExpiry(context, {
    phaseRejection: null,
    actorChannel: 'system',
    deadlineAt: drawGuessHintDeadline(state),
    notExpiredReason: DRAWGUESS_REASONS.deadline,
    dispatch: () => {
      const count = computeRevealedCount(
        phase.phaseStartAt,
        context.nowMs,
        state.config.hintRevealIntervalSeconds,
        phase.word.length,
      );
      return commitDrawGuess(
        [{ type: 'drawguess.hint.revealed', count }],
        hintEffects(
          state,
          state.phaseRevision,
          nextHintAt(state, phase.phaseStartAt, phase.word.length, count, phase.deadlineAt),
        ),
      );
    },
  });
}

function dealWords(
  state: DrawGuessState,
  turnIndex: number,
  choices: readonly DrawGuessWordChoice[],
  context: CommandContext,
  gameSequence: number,
): DrawGuessDecision {
  if (
    state.gameSequence !== gameSequence ||
    state.phase.kind !== 'wordSelect' ||
    state.turnIndex !== turnIndex
  )
    return reject(DRAWGUESS_REASONS.stale);
  if (state.phase.choices.length > 0) return reject(DRAWGUESS_REASONS.wordsDealt);
  if (choices.length === 0) return reject(DRAWGUESS_REASONS.emptyChoices);
  const deadlineAt = context.nowMs + DRAWGUESS_WORD_SELECT_SECONDS * 1000;
  return commitDrawGuess(
    [
      {
        type: 'drawguess.words.dealt',
        turnIndex,
        choices: [...choices],
        deadlineAt,
      },
    ],
    // wordSelect carries a deadline; pin the arming. phaseRevision does
    // not advance on words.dealt, so the pin carries the current one.
    [settleDueEffect(state, state.phaseRevision, deadlineAt)],
  );
}

function beginDrawing(
  state: DrawGuessState,
  choice: DrawGuessWordChoice,
  context: CommandContext,
): DrawGuessDecision {
  if (state.phase.kind !== 'wordSelect') return reject(DRAWGUESS_REASONS.phase);
  const phaseStartAt = context.nowMs;
  const deadlineAt = phaseStartAt + DRAWGUESS_DRAWING_DURATION_SECONDS * 1000;
  return commitDrawGuess(
    [
      {
        type: 'drawguess.word.chosen',
        turnIndex: state.turnIndex,
        word: choice.word,
        pinyinInitials: choice.pinyinInitials,
        revealOrder: [...createRevealOrder(choice.word.length, context.randomSeed)],
        phaseStartAt,
        deadlineAt,
      },
    ],
    // word.chosen is a phase transition (phaseRevision +1); pin the
    // evolved identity. Both callers (manual chooseWord and the
    // wordSelect-timeout auto-assign) arm through this one function.
    // The chosen word is the only one the table plays, so only it is
    // recorded as seen; the unchosen candidates stay drawable.
    [
      settleDueEffect(state, state.phaseRevision + 1, deadlineAt),
      ...hintEffects(
        state,
        state.phaseRevision + 1,
        nextHintAt(state, phaseStartAt, choice.word.length, 0, deadlineAt),
      ),
      {
        type: 'drawguess.word.recordSeen',
        payload: {
          gameSequence: state.gameSequence,
          turnIndex: state.turnIndex,
          word: choice.word,
          participantUserIds: getDrawGuessParticipantUserIds(state),
        },
      },
    ],
  );
}

/** Drawer picks one of the 3 dealt choices. */
function chooseWord(
  state: DrawGuessState,
  word: string,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const stale = checkRevision(state, phaseRevision, turnIndex);
  if (stale !== null) return stale;
  if (state.phase.kind !== 'wordSelect') return reject(DRAWGUESS_REASONS.phase);
  const lateSubmission = rejectIfPastDeadline<DrawGuessEvent, DrawGuessEffect>(
    state.phase.deadlineAt,
    context.nowMs,
    DRAWGUESS_REASONS.stale,
  );
  if (lateSubmission !== null) return lateSubmission;
  if (state.phase.choices.length === 0) return reject(DRAWGUESS_REASONS.emptyChoices);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (resolved.value !== state.phase.drawerSeat) return reject(DRAWGUESS_REASONS.notDrawer);
  const choice = state.phase.choices.find((candidate) => candidate.word === word);
  if (choice === undefined) return reject(DRAWGUESS_REASONS.invalidWord);
  return beginDrawing(state, choice, context);
}

function isValidStrokeInput(stroke: DrawGuessStroke, seat: number): boolean {
  return (
    typeof stroke.id === 'string' &&
    stroke.id.length > 0 &&
    stroke.authorSeat === seat &&
    ['brush', 'eraser', 'line', 'rectangle', 'ellipse', 'fill'].includes(stroke.kind)
  );
}

function resolveDrawerCommand(
  state: DrawGuessState,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision | { readonly seat: number } {
  const stale = checkRevision(state, phaseRevision, turnIndex);
  if (stale !== null) return stale;
  const deadline = checkDrawingDeadline(state, context);
  if (deadline !== null) return deadline;
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (state.phase.kind !== 'drawing' || resolved.value !== state.phase.drawerSeat)
    return reject(DRAWGUESS_REASONS.notDrawer);
  return { seat: resolved.value };
}

const GUESS_WINDOW_MS = 10_000;
const GUESSES_PER_WINDOW = 5;
const MESSAGE_BUDGET_BYTES = 1_000_000;
const textEncoder = new TextEncoder();

/** Reserve the remaining chat, score changes, media reservation and wire envelope before accepting ink. */
function fitsDrawingBudget(state: DrawGuessState, stroke: DrawGuessStroke): boolean {
  const { phase } = state;
  if (phase.kind !== 'drawing') throw new Error('Expected a drawing for the stroke budget');
  const attempts =
    (state.config.numberOfPlayers - 1) *
    GUESSES_PER_WINDOW *
    Math.ceil((DRAWGUESS_DRAWING_DURATION_SECONDS * 1000) / GUESS_WINDOW_MS);
  // A JSON-escaped UTF-16 unit costs at most six bytes. 64 includes the timestamp, seat and delimiters.
  const chatReserve =
    Math.max(0, attempts - phase.guessLog.length) * (64 + 6 * DRAWGUESS_GUESS_TEXT_MAX_LENGTH);
  const envelopeReserve = 16 * 1024;
  const next = { ...state, phase: { ...phase, strokes: [...phase.strokes, stroke] } };
  return (
    textEncoder.encode(JSON.stringify(next)).byteLength + chatReserve + envelopeReserve <=
    MESSAGE_BUDGET_BYTES
  );
}

function addStroke(
  state: DrawGuessState,
  stroke: DrawGuessStroke,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const resolved = resolveDrawerCommand(state, phaseRevision, turnIndex, context);
  if ('kind' in resolved) return resolved;
  if (!isValidStrokeInput(stroke, resolved.seat)) return reject(DRAWGUESS_REASONS.invalidStroke);
  if (state.phase.kind !== 'drawing') return reject(DRAWGUESS_REASONS.phase);
  if (
    state.phase.strokes.length >= DRAWGUESS_MAX_STROKES_PER_TURN ||
    !fitsDrawingBudget(state, stroke)
  )
    return reject(DRAWGUESS_REASONS.strokeLimit);
  if (state.phase.strokes.some((existing) => existing.id === stroke.id))
    return reject(DRAWGUESS_REASONS.invalidStroke);
  return commitDrawGuess([{ type: 'drawguess.stroke.added', turnIndex, stroke }]);
}

function undoStroke(
  state: DrawGuessState,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const resolved = resolveDrawerCommand(state, phaseRevision, turnIndex, context);
  if ('kind' in resolved) return resolved;
  return commitDrawGuess([{ type: 'drawguess.stroke.undone', turnIndex }]);
}

function clearStrokes(
  state: DrawGuessState,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const resolved = resolveDrawerCommand(state, phaseRevision, turnIndex, context);
  if ('kind' in resolved) return resolved;
  return commitDrawGuess([{ type: 'drawguess.strokes.cleared', turnIndex }]);
}

function endRound(state: DrawGuessState, context: CommandContext): DrawGuessDecision {
  if (state.phase.kind !== 'drawing') return reject(DRAWGUESS_REASONS.phase);
  const deadlineAt = context.nowMs + DRAWGUESS_ROUND_END_SECONDS * 1000;
  return commitDrawGuess(
    [
      {
        type: 'drawguess.round.ended',
        turnIndex: state.turnIndex,
        drawerSeat: state.phase.drawerSeat,
        word: state.phase.word,
        deadlineAt,
      },
    ],
    // round.ended is a phase transition (phaseRevision +1); pin the evolved identity.
    [settleDueEffect(state, state.phaseRevision + 1, deadlineAt)],
  );
}

function submitGuess(
  state: DrawGuessState,
  text: string,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const stale = checkRevision(state, phaseRevision, turnIndex);
  if (stale !== null) return stale;
  const deadline = checkDrawingDeadline(state, context);
  if (deadline !== null) return deadline;
  if (state.phase.kind !== 'drawing') return reject(DRAWGUESS_REASONS.phase);
  const resolved = resolveDrawGuessGuesser(state, context, state.phase.drawerSeat);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (state.phase.guessedSeats.includes(resolved.value)) return reject(DRAWGUESS_REASONS.locked);
  if (!isValidGuessText(text)) return reject(DRAWGUESS_REASONS.invalidGuess);
  // Sliding-window spam guard: at most 5 accepted guesses per seat per 10 seconds.
  // Uses the turn-scoped guessLog timestamps so no extra state or codec fields are
  // needed; rejected guesses are never logged.
  const recentAttempts = state.phase.guessLog.filter(
    (entry) => entry.seat === resolved.value && entry.at > context.nowMs - GUESS_WINDOW_MS,
  ).length;
  if (recentAttempts >= GUESSES_PER_WINDOW) {
    return reject(DRAWGUESS_REASONS.rateLimited);
  }
  const correct = isCorrectGuess(text, state.phase.word);
  const guesserScore = correct
    ? computeGuesserScore(computeScoringRemainingMs(state.phase.phaseStartAt, context.nowMs))
    : 0;
  // 开局要求满员且座位只在大厅变动，猜题者数 = 席位数 − 画手；机器人席位由房主接管猜词，一样计入。
  const previousDeadlineAt = state.phase.deadlineAt;
  const deadlineAt = correct
    ? computeDeadlineAfterGuess(
        state.phase.deadlineAt,
        context.nowMs,
        state.phase.guessedSeats.length + 1,
        state.config.numberOfPlayers - 1,
      )
    : state.phase.deadlineAt;
  return commitDrawGuess(
    [
      {
        type: 'drawguess.guess.submitted',
        turnIndex,
        seat: resolved.value,
        text,
        correct,
        at: context.nowMs,
        guesserScore,
        drawerScore: correct
          ? computeDrawerRoundGain(
              guesserScore,
              state.phase.guessedSeats.length,
              state.phase.turnScores[state.phase.drawerSeat] ?? 0,
            )
          : 0,
        deadlineAt,
      },
    ],
    // Compression re-arms: a shortened deadline gets a fresh settle
    // effect pinned to it (the parked one no-ops on deadlineAt
    // mismatch). No compression (wrong guess, or already at the
    // floor) means no new effect — the old arming stays valid, and
    // phaseRevision does not advance on a guess.
    deadlineAt !== previousDeadlineAt
      ? [settleDueEffect(state, state.phaseRevision, deadlineAt)]
      : [],
  );
}

function sendReaction(
  state: DrawGuessState,
  reaction: DrawGuessReaction,
  phaseRevision: number,
  turnIndex: number,
  context: CommandContext,
): DrawGuessDecision {
  const stale = checkRevision(state, phaseRevision, turnIndex);
  if (stale !== null) return stale;
  if (state.phase.kind !== 'drawing' && state.phase.kind !== 'roundEnd')
    return reject(DRAWGUESS_REASONS.phase);
  if (!DRAWGUESS_REACTIONS.some((candidate) => candidate === reaction))
    return reject(DRAWGUESS_REASONS.reaction);
  const expired = rejectIfPastDeadline<DrawGuessEvent, DrawGuessEffect>(
    state.phase.deadlineAt,
    context.nowMs,
    DRAWGUESS_REASONS.expired,
  );
  if (expired !== null) return expired;
  const actingSeat = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (actingSeat.kind === 'rejected') return reject(actingSeat.reason);
  if (actingSeat.value === state.phase.drawerSeat) return reject(DRAWGUESS_REASONS.reactionSelf);
  if (Object.prototype.hasOwnProperty.call(state.phase.reactionsBySeat, actingSeat.value)) {
    return reject(DRAWGUESS_REASONS.reactionAlreadySent);
  }
  return commitDrawGuess([
    {
      type: 'drawguess.reaction.sent',
      turnIndex,
      seat: actingSeat.value,
      reaction,
    },
  ]);
}

function reserveDrawing(state: DrawGuessState, context: CommandContext): DrawGuessDecision {
  if (state.phase.kind !== 'roundEnd') return reject(DRAWGUESS_REASONS.phase);
  const resolved = resolveActingSeat(state, state.config.numberOfPlayers, context);
  if (resolved.kind === 'rejected') return reject(resolved.reason);
  if (resolved.value !== state.phase.drawerSeat) return reject(DRAWGUESS_REASONS.notDrawer);
  if (state.phase.reservation !== null) return reject(DRAWGUESS_REASONS.reservation);
  return commitDrawGuess([
    {
      type: 'drawguess.drawing.reserved',
      turnIndex: state.turnIndex,
      submissionId: `drawguess-submission:${context.commandId}`,
      entryId: `drawguess-entry:${context.commandId}`,
      authorSeat: resolved.value,
      reservedAt: context.nowMs,
    },
  ]);
}

function commitDrawing(
  state: DrawGuessState,
  turnIndex: number,
  submissionId: string,
  objectKey: string,
  byteLength: number,
  sha256: string,
  replay: DrawingReplayReference | null | undefined,
): DrawGuessDecision {
  if (state.phase.kind !== 'roundEnd' || state.turnIndex !== turnIndex)
    return reject(DRAWGUESS_REASONS.stale);
  const reservation = state.phase.reservation;
  if (reservation === null || reservation.submissionId !== submissionId)
    return reject(DRAWGUESS_REASONS.reservation);
  if (state.phase.pngEntry !== null) return reject(DRAWGUESS_REASONS.stale);
  return commitDrawGuess([
    {
      type: 'drawguess.drawing.committed',
      turnIndex,
      pngEntry: {
        objectKey,
        contentType: 'image/png',
        width: 1024,
        height: 768,
        byteLength,
        sha256,
        ...(replay !== undefined ? { replay } : {}),
      },
    },
  ]);
}

function restartGame(
  state: DrawGuessState,
  command: Extract<DrawGuessPublicCommand, { readonly type: 'drawguess.game.restart' }>,
  context: CommandContext,
): DrawGuessDecision {
  const hostRejection = requireHost<DrawGuessEvent, DrawGuessEffect>(context, state.hostUserId);
  if (hostRejection !== null) return hostRejection;
  const currentPhase =
    state.phase.kind === 'lobby' ? 'lobby' : state.phase.kind === 'ended' ? 'ended' : 'playing';
  if (command.gameSequence !== state.gameSequence || command.expectedPhase !== currentPhase)
    return reject(DRAWGUESS_REASONS.staleRestart);
  return commitDrawGuess([{ type: 'drawguess.game.returnedToLobby' }]);
}

/** The deadline the expiry guard reads; phases that cannot expire carry none. Exported so the Worker settle handler can compare a delivery against the same fact. */
export function expiringPhaseDeadlineAt(state: DrawGuessState): number | null {
  switch (state.phase.kind) {
    case 'wordSelect':
    case 'drawing':
    case 'roundEnd':
      return state.phase.deadlineAt;
    default:
      return null;
  }
}

/** Settles the current phase once every expiry gate has passed. */
function dispatchExpiredPhase(state: DrawGuessState, context: CommandContext): DrawGuessDecision {
  switch (state.phase.kind) {
    case 'wordSelect': {
      if (state.phase.choices.length === 0) return reject(DRAWGUESS_REASONS.emptyChoices);
      const choice = randomPick(
        state.phase.choices,
        createSeededRng(`${context.randomSeed}:drawguess-autoassign`),
      );
      return beginDrawing(state, choice, context);
    }
    case 'drawing':
      return endRound(state, context);
    case 'roundEnd': {
      const nextTurn = state.turnIndex + 1;
      if (nextTurn >= getDrawGuessTotalTurns(state)) {
        const event: Extract<DrawGuessEvent, { readonly type: 'drawguess.game.ended' }> = {
          type: 'drawguess.game.ended',
          // Running scores are sparse: a seat that never earned points has zero.
          totalScores: Object.fromEntries(
            state.drawerQueue.map((seat) => [seat, state.scores[seat] ?? 0]),
          ),
        };
        const effect = completionEffect(state, event, context);
        return commitDrawGuess([event], effect === null ? [] : [effect]);
      }
      const drawerSeat = state.drawerQueue[nextTurn % state.drawerQueue.length];
      if (drawerSeat === undefined) return reject(DRAWGUESS_REASONS.phase);
      return commitDrawGuess(
        [{ type: 'drawguess.turn.started', turnIndex: nextTurn, drawerSeat }],
        [dealEffect(nextTurn)],
      );
    }
    default:
      return reject(DRAWGUESS_REASONS.phase);
  }
}

/** Advances an expired phase; idempotent on phaseRevision. */
function expirePhase(
  state: DrawGuessState,
  context: CommandContext,
  actorChannel: PhaseExpiryActorChannel = 'system',
): DrawGuessDecision {
  // Shared guard sequence (E-2): phase, actor, then the deadline.
  // System channel only (D3, 2026-11-05 — the public expire command
  // was deleted): no actor gate and no revision gate (staleness is
  // the Worker's isCurrent check); the guard resolves the system
  // actor.
  // The host retry (`drawguess.phase.retrySettle`) runs the same
  // guard sequence and the same dispatch, only on the uncontrolled-
  // user channel: the decide case gates the host first, then calls
  // this with `actorChannel: 'uncontrolledUser'`. It is not an expire
  // send — the retry re-drives the current phase's settle, never a
  // client-sent expiry.
  return guardPhaseExpiry(context, {
    phaseRejection:
      state.phase.kind === 'wordSelect' ||
      state.phase.kind === 'drawing' ||
      state.phase.kind === 'roundEnd'
        ? null
        : reject(DRAWGUESS_REASONS.phase),
    actorChannel,
    deadlineAt: expiringPhaseDeadlineAt(state),
    notExpiredReason: DRAWGUESS_REASONS.deadline,
    dispatch: () => dispatchExpiredPhase(state, context),
  });
}

function decidePublicCommand(
  state: DrawGuessState,
  command: DrawGuessPublicCommand,
  context: CommandContext,
): DrawGuessDecision {
  switch (command.type) {
    case 'room.seat.take':
    case 'room.seat.leave':
    case 'room.seat.kick':
    case 'room.seat.clear':
    case 'room.seat.fillBots':
    case 'room.profile.update':
    case 'drawguess.config.update':
      return decideDrawGuessRoom(state, command, context);
    case 'drawguess.game.begin':
      return startGame(state, context);
    case 'drawguess.word.choose':
      return chooseWord(state, command.word, command.phaseRevision, command.turnIndex, context);
    case 'drawguess.stroke.add':
      return addStroke(state, command.stroke, command.phaseRevision, command.turnIndex, context);
    case 'drawguess.stroke.undo':
      return undoStroke(state, command.phaseRevision, command.turnIndex, context);
    case 'drawguess.stroke.clear':
      return clearStrokes(state, command.phaseRevision, command.turnIndex, context);
    case 'drawguess.guess.submit':
      return submitGuess(state, command.text, command.phaseRevision, command.turnIndex, context);
    case 'drawguess.reaction.send':
      return sendReaction(
        state,
        command.reaction,
        command.phaseRevision,
        command.turnIndex,
        context,
      );
    case 'drawguess.drawing.reserve':
      return reserveDrawing(state, context);
    case 'drawguess.game.restart':
      return restartGame(state, command, context);
    case 'drawguess.phase.retrySettle': {
      // Host self-rescue (D3 follow-up): re-drives the current phase's
      // settle through the same guard sequence and dispatch as the
      // scheduled delivery, on the uncontrolled-user channel. A host
      // acting through a takeover seat is rejected by requireHost.
      const hostRejection = requireHost<DrawGuessEvent, DrawGuessEffect>(context, state.hostUserId);
      if (hostRejection !== null) return hostRejection;
      return expirePhase(state, context, 'uncontrolledUser');
    }
    default:
      return reject(DRAWGUESS_REASONS.phase);
  }
}

function decideInternalCommand(
  state: DrawGuessState,
  command: DrawGuessInternalCommand,
  context: CommandContext,
): DrawGuessDecision {
  switch (command.type) {
    case 'drawguess.words.dealt':
      return dealWords(state, command.turnIndex, command.choices, context, command.gameSequence);
    case 'drawguess.drawing.committed':
      return commitDrawing(
        state,
        command.turnIndex,
        command.submissionId,
        command.objectKey,
        command.byteLength,
        command.sha256,
        command.replay,
      );
    case 'drawguess.hint.reveal':
      return revealHint(state, context);
    case 'drawguess.phase.settleExpired':
      return expirePhase(state, context);
    default:
      return reject(DRAWGUESS_REASONS.phase);
  }
}

/** Decides public and internal commands against the current authoritative state. */
export function decideDrawGuessCommand(
  state: DrawGuessState,
  command: DrawGuessCommand,
  context: CommandContext,
): DrawGuessDecision {
  if (isDrawGuessInternalCommand(command)) return decideInternalCommand(state, command, context);
  return decidePublicCommand(state, command, context);
}

/** Narrows worker-dispatched internal commands from the public command union. */
function isDrawGuessInternalCommand(
  command: DrawGuessCommand,
): command is DrawGuessInternalCommand {
  return (
    command.type === 'drawguess.words.dealt' ||
    command.type === 'drawguess.hint.reveal' ||
    command.type === 'drawguess.drawing.committed' ||
    command.type === 'drawguess.phase.settleExpired'
  );
}

/** Projects domain phases into the shared room lifecycle. */
export function getDrawGuessLifecycle(state: DrawGuessState): CommonGameLifecycle {
  return state.phase.kind === 'lobby'
    ? 'setup'
    : state.phase.kind === 'ended'
      ? 'ended'
      : 'ongoing';
}

export const drawGuessEngine = {
  gameType: DRAWGUESS_GAME_TYPE,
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
  decide: decideDrawGuessCommand,
  evolve: evolveDrawGuessState,
  normalize: normalizeDrawGuessState,
  getLifecycle: getDrawGuessLifecycle,
} satisfies GameEngineDefinition<
  typeof DRAWGUESS_GAME_TYPE,
  DrawGuessState,
  DrawGuessConfig,
  DrawGuessCommand,
  DrawGuessEvent,
  DrawGuessEffect
>;
