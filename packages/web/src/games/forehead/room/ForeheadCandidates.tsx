/** The cards the acting seat guesses from. One card is one key; its name says its state. */

import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';

import { Pressable } from '@/components/Pressable';
import { ForeheadCardArt } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';
import IconCheckmark from '~icons/ion/checkmark';
import IconClose from '~icons/ion/close';

import type { ForeheadActivePanel } from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';

/** Sorting: a press marks or restores a card. Picking: a press chooses the guess. */
export type ForeheadCandidatesMode =
  | { readonly kind: 'sort' }
  | {
      readonly kind: 'pick';
      readonly pickedId: string | null;
      readonly onPick: (cardId: string | null) => void;
      /** The guess is on its way: the pick stays as it was sent. */
      readonly isSubmitting: boolean;
    };

type CardLook = 'normal' | 'excluded' | 'wrong' | 'picked';

interface CandidateKey {
  readonly look: CardLook;
  /** What the card says after its word; empty when the word is enough. */
  readonly status: string;
  readonly onPress: (() => void) | null;
}

function resolveCandidate(
  cardId: string,
  panel: ForeheadActivePanel,
  marks: ForeheadMarks,
  mode: ForeheadCandidatesMode,
): CandidateKey {
  if (panel.wrongIds.includes(cardId)) return { look: 'wrong', status: '猜错', onPress: null };
  const isExcluded = marks.excludedIds.has(cardId);
  if (mode.kind === 'sort') {
    return {
      look: isExcluded ? 'excluded' : 'normal',
      status: isExcluded ? '已排除，点按恢复' : '点按排除',
      onPress: () => marks.toggle(cardId),
    };
  }
  if (isExcluded) return { look: 'excluded', status: '已排除', onPress: null };
  const isPicked = mode.pickedId === cardId;
  return {
    look: isPicked ? 'picked' : 'normal',
    status: isPicked ? '已选中，点按取消' : '点按选择',
    onPress: mode.isSubmitting ? null : () => mode.onPick(isPicked ? null : cardId),
  };
}

export function ForeheadCandidates({
  panel,
  marks,
  mode,
}: {
  readonly panel: ForeheadActivePanel;
  readonly marks: ForeheadMarks;
  readonly mode: ForeheadCandidatesMode;
}) {
  return (
    // role="list": Safari drops the list role of a list styled without markers.
    <ul className="forehead-grid" role="list">
      {panel.candidateIds.map((cardId) => {
        const { name } = getForeheadCard(cardId);
        const { look, status, onPress } = resolveCandidate(cardId, panel, marks, mode);
        return (
          <li key={cardId} className="forehead-cell">
            <Pressable
              fill
              pressFeedback="face"
              focusRing="inset"
              aria-label={`${name}，${status}`}
              disabled={onPress === null}
              onClick={onPress ?? undefined}
              data-testid={TESTIDS.foreheadCard(cardId)}
            >
              <span className="card-face forehead-card" data-look={look}>
                <span className="forehead-card-picture">
                  <ForeheadCardArt cardId={cardId} />
                </span>
                <span className="forehead-card-word">{name}</span>
                {look === 'wrong' && (
                  <span className="forehead-card-mark" data-mark="wrong">
                    <IconClose aria-hidden />
                    猜错
                  </span>
                )}
                {look === 'picked' && (
                  <span className="forehead-card-mark" data-mark="picked">
                    <IconCheckmark aria-hidden />
                  </span>
                )}
              </span>
            </Pressable>
          </li>
        );
      })}
    </ul>
  );
}
