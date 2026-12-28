/**
 * Who has just guessed their card. Solving is the game's big moment and happens on one player's
 * phone: this turns each seat that newly reads solved into one announcement for this viewer, a
 * celebration on the solver's own device and a notice on everyone else's.
 */

import {
  type ForeheadSelfView,
  type ForeheadView,
  getForeheadPenalty,
} from '@game-judge/game-engine/games/forehead/public';
import { getBotDisplayName } from '@game-judge/game-engine/platform/room/getBotDisplayName';
import { useEffect, useEffectEvent, useState } from 'react';

import { useAppVisibility } from '@/features/product/hooks/useAppVisibility';

import {
  type ForeheadStageModel,
  nameForeheadSeat,
  toForeheadStageModel,
} from '../foreheadStageModel';

export interface ForeheadSolvedNews {
  /** One announcement per seat of one game. */
  readonly key: string;
  /** The seat with its player, as the rest of the table reads it: 「3 号小林」. */
  readonly name: string;
  /** The card, where this viewer may know it; null for a viewer without cards. */
  readonly cardId: string | null;
  readonly penalty: number;
  /** The viewer's own seat, not one they only watch or control. */
  readonly isSelf: boolean;
  /** Seats still guessing now; none means the game is over. */
  readonly remaining: number;
}

interface ForeheadNewsQueue {
  readonly gameSequence: number;
  /** In the order this device saw them. */
  readonly seenKeys: readonly string[];
  readonly closedKeys: readonly string[];
}

/** How long a notice of someone else's guess stays on a visible screen before it closes itself. */
const SOLVED_NOTICE_MS = 3600;

/**
 * The card of a solved seat as this viewer may see it: their own once they solved, otherwise what
 * the panel on screen shows of the others.
 */
function findVisibleCard(
  self: ForeheadSelfView,
  { panel }: ForeheadStageModel,
  seat: number,
): string | null {
  if (self.kind === 'solved' && self.seat === seat) return self.cardId;
  if (panel.kind !== 'active' && panel.kind !== 'solved') return null;
  if (panel.kind === 'solved' && panel.seat === seat) return panel.cardId;
  return panel.others.find((entry) => entry.seat === seat)?.cardId ?? null;
}

/** Every seat that has solved in the game on screen, with what this viewer may say about it. */
export function listForeheadSolved(
  view: ForeheadView,
  userId: string,
  controlledSeat: number | null,
): readonly ForeheadSolvedNews[] {
  const { phase, gameSequence } = view;
  if (phase.kind === 'ended') {
    // The last guess ended the game: its result names every card.
    return phase.result.rows
      .filter((row) => row.solvedLap !== null)
      .map((row) => ({
        key: `${gameSequence}:${row.seat}`,
        name: nameForeheadSeat({
          seat: row.seat,
          displayName: row.profile?.displayName ?? getBotDisplayName(row.seat),
          isBot: row.userId === null,
        }),
        cardId: row.cardId,
        penalty: getForeheadPenalty(row.askCount, row.wrongCount),
        isSelf: row.userId === userId,
        remaining: 0,
      }));
  }
  const stage = toForeheadStageModel(view, controlledSeat);
  if (phase.kind !== 'playing' || stage === null) return [];
  const { seats } = stage.board;
  const remaining = seats.filter((entry) => entry.status === 'active').length;
  return seats
    .filter((entry) => entry.status === 'solved')
    .map((entry) => ({
      key: `${gameSequence}:${entry.seat}`,
      name: nameForeheadSeat(entry),
      cardId: findVisibleCard(phase.self, stage, entry.seat),
      penalty: entry.penalty,
      isSelf: phase.self.kind === 'solved' && phase.self.seat === entry.seat,
      remaining,
    }));
}

export interface ForeheadSolvedAnnouncer {
  /**
   * The announcement on screen; the next one follows once it is gone. The viewer's own comes first
   * and stays until they close it; someone else's also closes itself.
   */
  readonly news: ForeheadSolvedNews | null;
  /** Closes it. Once the game is over the ranking behind it names everyone: all of them close. */
  readonly dismiss: (key: string) => void;
}

/**
 * Announces each seat once, when this device first sees it solved. Seats that had solved before
 * the room was opened are history, not news. Only the keys are kept: what an announcement says is
 * read from the game on screen, so it counts who is guessing now and is gone with its game.
 */
export function useForeheadSolvedNews(
  view: ForeheadView,
  userId: string,
  controlledSeat: number | null,
): ForeheadSolvedAnnouncer {
  const solved = listForeheadSolved(view, userId, controlledSeat);
  const { gameSequence } = view;
  const [queue, setQueue] = useState<ForeheadNewsQueue>(() => {
    const history = solved.map((entry) => entry.key);
    return { gameSequence, seenKeys: history, closedKeys: history };
  });
  // A device already in the room may receive its first snapshot of a new game after a solve.
  const current =
    queue.gameSequence === gameSequence ? queue : { gameSequence, seenKeys: [], closedKeys: [] };
  const { seenKeys, closedKeys } = current;
  const freshKeys = solved.map((entry) => entry.key).filter((key) => !seenKeys.includes(key));
  if (current !== queue || freshKeys.length > 0) {
    setQueue({ ...current, seenKeys: [...seenKeys, ...freshKeys] });
  }

  const waiting = seenKeys
    .filter((key) => !closedKeys.includes(key))
    .flatMap((key) => solved.filter((entry) => entry.key === key));
  // The viewer's own goes before the rest, so closing someone else's never closes it with them.
  const news = waiting.find((entry) => entry.isSelf) ?? waiting[0] ?? null;
  const dismiss = (key: string) =>
    setQueue((latest) => {
      if (
        latest.gameSequence !== gameSequence ||
        news?.key !== key ||
        latest.closedKeys.includes(key)
      ) {
        return latest;
      }
      return {
        ...latest,
        closedKeys: news.remaining === 0 ? latest.seenKeys : [...latest.closedKeys, key],
      };
    });
  const expire = useEffectEvent(dismiss);
  const noticeKey = news === null || news.isSelf ? null : news.key;
  // A notice nobody can see keeps its time for when the player is back.
  const isVisible = useAppVisibility();
  useEffect(() => {
    if (noticeKey === null || !isVisible) return undefined;
    const timer = setTimeout(() => expire(noticeKey), SOLVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [noticeKey, isVisible]);
  return { news, dismiss };
}
