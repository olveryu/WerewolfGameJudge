/**
 * The cards a seat crossed out. The room keeps the list, so everyone sees how many cards each seat
 * has ruled out and the marks follow the player to another device. A press shows at once; the
 * whole list goes to the room behind it, one command at a time, and a list the room did not take
 * falls back to the room's. Each seat has its own list on its way: a host who marks for a test
 * seat and then for their own loses neither.
 */

import { useRef, useState } from 'react';

import { presentRoomCommandFailure } from '@/features/room/link/presentRoomCommandFailure';
import {
  getRoomCommandFailureReason,
  isSuccessfulRoomCommand,
} from '@/features/room/link/roomCommandResult';
import type { ForeheadRoomSession } from '@/games/forehead/model/ForeheadRoomSession';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { getForeheadRoomCommandFailureMessage } from '../foreheadRoomCommandFailureMessage';
import type { ForeheadCardPanel } from '../foreheadStageModel';

const SAVE_LABEL = '保存排除';

export interface ForeheadMarks {
  /** Crossed-out cards that can still be guessed; a wrong card is locked by the room instead. */
  readonly excludedIds: ReadonlySet<string>;
  /** Cards neither wrong nor crossed out. */
  readonly selectableCount: number;
  readonly total: number;
  /** Crosses a card out, or puts it back. Only a seat that is still guessing changes its marks. */
  readonly toggle: (cardId: string) => void;
  readonly restoreAll: () => void;
}

/** A list the room has not taken yet, with the seat of the game it was made for. */
interface MarksDraft {
  readonly gameSequence: number;
  readonly seat: number;
  readonly controlledSeat: number | null;
  readonly excludedIds: readonly string[];
}

/** The newest such list of each seat, oldest seat first. */
type MarksDrafts = ReadonlyMap<string, MarksDraft>;

const NO_DRAFTS: MarksDrafts = new Map();

const getDraftKey = (gameSequence: number, seat: number) => `${gameSequence}:${seat}`;

type MarksSession = Pick<ForeheadRoomSession, 'dispatch'>;

function saveForeheadMarks(session: MarksSession, draft: MarksDraft) {
  const { gameSequence, seat, controlledSeat, excludedIds } = draft;
  return session.dispatch(
    { type: 'forehead.marks.set', gameSequence, expectedPhase: 'playing', seat, excludedIds },
    { controlledSeat, label: SAVE_LABEL, durable: false },
  );
}

/** Tells the player that a list was dropped, where the table does not already show why. */
function reportDroppedMarks(result: Awaited<ReturnType<typeof saveForeheadMarks>>): void {
  roomScreenLog.warn('forehead marks not saved', {
    outcome: result.kind,
    reason: getRoomCommandFailureReason(result),
  });
  // A rule answer means the seat or the game has moved on. A list that never arrived is the one
  // the player has to hear about: their marks jump back.
  if (result.kind === 'undelivered' || result.kind === 'unavailable') {
    presentRoomCommandFailure(
      `${SAVE_LABEL}失败`,
      result,
      getForeheadRoomCommandFailureMessage(result),
    );
  }
}

/** @param panel The cards of the seat acted for; null when it has none, which has no marks. */
export function useForeheadMarks({
  session,
  gameSequence,
  controlledSeat,
  panel,
}: {
  readonly session: MarksSession;
  readonly gameSequence: number;
  readonly controlledSeat: number | null;
  readonly panel: ForeheadCardPanel | null;
}): ForeheadMarks | null {
  const [drafts, setDrafts] = useState(NO_DRAFTS);
  // The sender outlives the render that started it: it reads the lists as they are now from here.
  const latest = useRef(NO_DRAFTS);
  const isSending = useRef(false);
  const replaceDrafts = (next: MarksDrafts) => {
    latest.current = next;
    setDrafts(next);
  };

  const send = async (): Promise<void> => {
    if (isSending.current) return;
    isSending.current = true;
    try {
      for (let [next] = latest.current; next !== undefined; [next] = latest.current) {
        const [key, draft] = next;
        const result = await saveForeheadMarks(session, draft);
        if (result.kind === 'cancelled') {
          // The player has left the room: nothing after this can be sent either.
          replaceDrafts(NO_DRAFTS);
          return;
        }
        // A list made meanwhile holds this one's marks as well and goes next, whatever the room
        // answered.
        if (latest.current.get(key) !== draft) continue;
        replaceDrafts(new Map([...latest.current].filter(([other]) => other !== key)));
        if (!isSuccessfulRoomCommand(result)) reportDroppedMarks(result);
      }
    } catch (error: unknown) {
      replaceDrafts(NO_DRAFTS);
      handleError(error, { label: SAVE_LABEL, logger: roomScreenLog, feedback: 'toast' });
    } finally {
      isSending.current = false;
    }
  };

  if (panel === null) return null;
  const isOpen = (cardId: string) =>
    panel.candidateIds.includes(cardId) &&
    !panel.wrongIds.includes(cardId) &&
    !(panel.kind === 'solved' && panel.cardId === cardId);
  const draftKey = getDraftKey(gameSequence, panel.seat);
  const shown = drafts.get(draftKey)?.excludedIds ?? panel.excludedIds;
  const excludedIds = new Set(shown.filter(isOpen));
  const replace = (isExcluded: (cardId: string) => boolean) => {
    if (panel.kind !== 'active') {
      throw new Error('[FAIL-FAST] Only a Forehead seat still guessing changes its marks');
    }
    const next: MarksDraft = {
      gameSequence,
      seat: panel.seat,
      controlledSeat,
      // Panel order, so the same marks are always the same list.
      excludedIds: panel.candidateIds.filter((cardId) => isOpen(cardId) && isExcluded(cardId)),
    };
    replaceDrafts(new Map(latest.current).set(draftKey, next));
    void send();
  };
  return {
    excludedIds,
    selectableCount: panel.candidateIds.length - panel.wrongIds.length - excludedIds.size,
    total: panel.candidateIds.length,
    toggle: (cardId) => {
      if (!isOpen(cardId)) throw new Error('[FAIL-FAST] Only a guessable Forehead card is marked');
      replace((id) => (id === cardId ? !excludedIds.has(id) : excludedIds.has(id)));
    },
    restoreAll: () => replace(() => false),
  };
}
