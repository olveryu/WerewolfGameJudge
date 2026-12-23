/**
 * The cards a player crossed out for themselves: a local note, never sent to the room. Each acting
 * seat keeps its own marks, so controlling a test seat and coming back changes neither set.
 */

import type { ForeheadTheme } from '@game-judge/game-engine/games/forehead/public';
import { z } from 'zod';

import { useScopedDraft } from '@/features/room/hooks/useScopedDraft';
import { showNoticeToast } from '@/utils/alertPresets';

import type { ForeheadCardPanel } from '../foreheadStageModel';

const NO_MARKS: readonly string[] = [];
const MARKS_SCHEMA = z
  .array(z.string().min(1))
  .refine((ids) => new Set(ids).size === ids.length, 'Marked cards must be distinct')
  .readonly();

export interface ForeheadMarks {
  /** Marked cards that can still be guessed; a wrong card is locked by the room instead. */
  readonly excludedIds: ReadonlySet<string>;
  /** Cards neither wrong nor marked. */
  readonly selectableCount: number;
  readonly total: number;
  readonly toggle: (cardId: string) => void;
  readonly restoreAll: () => void;
}

/** @param panel The cards of the seat acted for; null when it has none, which reads and writes no marks. */
export function useForeheadMarks({
  userId,
  roomId,
  gameSequence,
  themes,
  panel,
}: {
  readonly userId: string;
  /** The room instance: a room code can be reused by a later room. */
  readonly roomId: string;
  readonly gameSequence: number;
  readonly themes: readonly ForeheadTheme[];
  readonly panel: ForeheadCardPanel | null;
}): ForeheadMarks | null {
  const seat = panel === null ? null : panel.seat;
  const { draft, updateDraft, clear } = useScopedDraft({
    namespace: `forehead:excluded:${seat ?? 'none'}`,
    userId,
    roomId,
    scope: { gameSequence, seat, themes: themes.join('+') },
    initial: NO_MARKS,
    schema: MARKS_SCHEMA,
    onDiscarded: () =>
      showNoticeToast('手动排除的标记可能丢失', '本机存的标记读不出来，请重新排除'),
  });
  if (panel === null) return null;
  const isOpen = (cardId: string) =>
    panel.candidateIds.includes(cardId) && !panel.wrongIds.includes(cardId);
  const excludedIds = new Set(draft.filter(isOpen));
  return {
    excludedIds,
    selectableCount: panel.candidateIds.length - panel.wrongIds.length - excludedIds.size,
    total: panel.candidateIds.length,
    toggle: (cardId) => {
      if (!isOpen(cardId)) throw new Error('[FAIL-FAST] Only a guessable Forehead card is marked');
      updateDraft((current) => {
        const kept = current.filter(isOpen);
        return kept.includes(cardId) ? kept.filter((id) => id !== cardId) : [...kept, cardId];
      });
    },
    restoreAll: clear,
  };
}
