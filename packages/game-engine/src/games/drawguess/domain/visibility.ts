/** DrawGuess per-seat display: hide the answer and unrevealed hints from guessers. */

import { getBotDisplayName } from '../../../platform/room/getBotDisplayName';
import { buildSeatIdentityView, getSeatDisplayName } from '../../../platform/room/seatIdentity';
import { isBotOccupant, isBotSeat } from '../../../platform/room/seating';
import type {
  DrawGuessPhaseKind,
  DrawGuessReaction,
  DrawGuessState,
  DrawGuessTurnRecord,
} from '../state/types';
import { getDrawGuessUserSeat } from '../state/types';
import { buildHintText } from './rules';

type Phase = DrawGuessState['phase'];
type Drawing = Extract<Phase, { kind: 'drawing' }>;
type DrawingView = Omit<
  Drawing,
  'word' | 'guessLog' | 'revealOrder' | 'revealedCount' | 'pinyinInitials'
> & {
  readonly word: string | null;
  readonly hintText: string;
  readonly wordLength: number;
  readonly guessLog: readonly (Omit<Drawing['guessLog'][number], 'text'> & {
    readonly text: string | null;
  })[];
};

export type DrawGuessView = Omit<DrawGuessState, 'usedWords' | 'phase'> & {
  readonly phase: Exclude<Phase, { kind: 'drawing' }> | DrawingView;
};

/** Neither the word history used for dealing nor any future initials are sent to guessers. */
export function projectDrawGuessStateForUser(state: DrawGuessState, userId: string): DrawGuessView {
  const seat = getDrawGuessUserSeat(state, userId);
  const canRead = (target: number) =>
    seat === target || (state.hostUserId === userId && isBotSeat(state.roster, target));
  const { usedWords: _usedWords, phase, ...base } = state;
  if (phase.kind === 'wordSelect')
    return {
      ...base,
      phase: { ...phase, choices: canRead(phase.drawerSeat) ? phase.choices : [] },
    };
  if (phase.kind !== 'drawing') return { ...base, phase };
  const { word, guessLog, pinyinInitials, revealOrder, revealedCount, ...publicDrawing } = phase;
  const drawer = canRead(phase.drawerSeat);
  return {
    ...base,
    phase: {
      ...publicDrawing,
      word: drawer ? word : null,
      wordLength: word.length,
      hintText: buildHintText(pinyinInitials, revealOrder, revealedCount),
      guessLog: guessLog.map((entry) =>
        entry.correct && !drawer && !canRead(entry.seat) ? { ...entry, text: null } : entry,
      ),
    },
  };
}

export interface DrawGuessSeatView {
  readonly seat: number;
  readonly displayName: string;
  readonly isBot: boolean;
  readonly isDrawer: boolean;
  readonly isLocked: boolean;
  readonly score: number;
}

export interface DrawGuessGuessMessage {
  readonly seat: number;
  readonly displayName: string;
  /** 猜中者的原文被隐藏，客户端渲染为"xxx 猜中了"。 */
  readonly text: string | null;
  readonly correct: boolean;
  readonly at: number;
}

export interface DrawGuessViewModel {
  readonly phase: DrawGuessPhaseKind;
  readonly seats: readonly DrawGuessSeatView[];
  readonly drawerSeat: number | null;
  /** 仅画手可见；其他人为空。 */
  readonly word: string | null;
  /** 仅画手在 wordSelect 可见的候选词；其他人为空数组。 */
  readonly choices: readonly string[];
  /** 猜题者看到的拼音首字母提示，如 "d _ m"（字数另见 wordLength）；画手为 null。 */
  readonly hintText: string | null;
  readonly wordLength: number;
  readonly messages: readonly DrawGuessGuessMessage[];
  readonly roundScores: Readonly<Record<number, number>> | null;
  /** 全员猜中导致画手本轮收入清零时为 true；其余阶段为 false。 */
  readonly drawerZeroed: boolean;
  /** 本轮内各座位已得分数（作画期取 turnScores，结算期取 roundScores）；其余阶段为空对象。 */
  readonly turnScores: Readonly<Record<number, number>>;
  readonly totalScores: Readonly<Record<number, number>>;
  readonly deadlineAt: number | null;
  readonly scores: Readonly<Record<number, number>>;
  /** 本局已结束回合：内容在各自 roundEnd 已对全员公开，对所有观看者原样投影。 */
  readonly turnHistory: readonly DrawGuessTurnRecord[];
  /** Current-turn seat→reaction mapping, visible to all; history carries frozen copies. */
  readonly reactionsBySeat: Readonly<Record<number, DrawGuessReaction>>;
}

function buildSeatViews(
  state: DrawGuessState | DrawGuessView,
  drawerSeat: number | null,
): DrawGuessSeatView[] {
  const views: DrawGuessSeatView[] = [];
  for (let seat = 0; seat < state.config.numberOfPlayers; seat += 1) {
    const isReal = state.roster[seat] != null && !isBotOccupant(state.roster[seat]);
    const isBot = isBotSeat(state.roster, seat);
    if (!isReal && !isBot) continue;
    const guessed = state.phase.kind === 'drawing' && state.phase.guessedSeats.includes(seat);
    views.push({
      ...buildSeatIdentityView(state.roster, seat, getBotDisplayName),
      isDrawer: drawerSeat === seat,
      isLocked: guessed,
      score: state.scores[seat] ?? 0,
    });
  }
  return views;
}

function guessMessages(
  state: DrawGuessState | DrawGuessView,
  viewerSeat: number | null,
  isDrawer: boolean,
): DrawGuessGuessMessage[] {
  if (state.phase.kind !== 'drawing') return [];
  return state.phase.guessLog.map((entry) => ({
    seat: entry.seat,
    displayName: getSeatDisplayName(state.roster, entry.seat, getBotDisplayName),
    text: entry.correct && !isDrawer && entry.seat !== viewerSeat ? null : entry.text,
    correct: entry.correct,
    at: entry.at,
  }));
}

/**
 * Builds the cropped view model for one viewer.
 * @param viewerSeat Seat of the viewer; null for spectators without a seat.
 */
export function getDrawGuessViewModel(
  state: DrawGuessState | DrawGuessView,
  viewerSeat: number | null,
): DrawGuessViewModel {
  const phase = state.phase;
  const drawerSeat =
    phase.kind === 'wordSelect' || phase.kind === 'drawing' || phase.kind === 'roundEnd'
      ? phase.drawerSeat
      : null;
  const isDrawer = viewerSeat !== null && viewerSeat === drawerSeat;

  let word: string | null = null;
  let choices: readonly string[] = [];
  let hintText: string | null = null;
  let wordLength = 0;
  let deadlineAt: number | null = null;

  if (phase.kind === 'wordSelect') {
    deadlineAt = phase.deadlineAt;
    if (isDrawer) choices = phase.choices.map((choice) => choice.word);
  } else if (phase.kind === 'drawing') {
    deadlineAt = phase.deadlineAt;
    wordLength = 'wordLength' in phase ? phase.wordLength : phase.word.length;
    if (isDrawer) {
      word = phase.word;
    } else {
      hintText =
        'hintText' in phase
          ? phase.hintText
          : buildHintText(phase.pinyinInitials, phase.revealOrder, phase.revealedCount);
    }
  } else if (phase.kind === 'roundEnd') {
    deadlineAt = phase.deadlineAt;
    word = phase.word;
    wordLength = phase.word.length;
  } else if (phase.kind === 'ended') {
    wordLength = 0;
  }

  return {
    phase: phase.kind,
    seats: buildSeatViews(state, drawerSeat),
    drawerSeat,
    word,
    choices,
    hintText,
    wordLength,
    messages: guessMessages(state, viewerSeat, isDrawer),
    roundScores: phase.kind === 'roundEnd' ? phase.roundScores : null,
    drawerZeroed: phase.kind === 'roundEnd' ? phase.drawerZeroed : false,
    turnScores:
      phase.kind === 'drawing'
        ? phase.turnScores
        : phase.kind === 'roundEnd'
          ? phase.roundScores
          : {},
    totalScores: phase.kind === 'ended' ? phase.totalScores : state.scores,
    deadlineAt,
    scores: state.scores,
    turnHistory: state.turnHistory,
    reactionsBySeat:
      phase.kind === 'drawing' || phase.kind === 'roundEnd' ? phase.reactionsBySeat : {},
  };
}
