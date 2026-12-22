/**
 * The cards a seat guesses from. One card is one key; its name says its state. Once the seat has
 * solved, the same cards stay as a list to read: its own one marked, the rest as it left them.
 */

import { getForeheadCard } from '@game-judge/game-engine/games/forehead/public';

import { Pressable } from '@/components/Pressable';
import { ForeheadCardArt } from '@/games/forehead/components/ForeheadCardArt';
import { TESTIDS } from '@/testids';
import IconCheckmark from '~icons/ion/checkmark';
import IconClose from '~icons/ion/close';

import type { ForeheadCardPanel } from './foreheadStageModel';
import type { ForeheadMarks } from './hooks/useForeheadMarks';

/** Sorting: a press marks or restores a card. Picking: a press chooses the guess. Solved: no keys. */
export type ForeheadCandidatesMode =
  | { readonly kind: 'sort' }
  | {
      readonly kind: 'pick';
      readonly pickedId: string | null;
      readonly onPick: (cardId: string | null) => void;
      /** The guess is on its way: the pick stays as it was sent. */
      readonly isSubmitting: boolean;
    }
  | { readonly kind: 'solved'; readonly ownId: string };

type CardLook = 'normal' | 'excluded' | 'wrong' | 'picked' | 'own';

interface CandidateKey {
  readonly look: CardLook;
  /** What the card says after its word; empty when the word is enough. */
  readonly status: string;
  readonly onPress: (() => void) | null;
}

function resolveCandidate(
  cardId: string,
  panel: ForeheadCardPanel,
  marks: ForeheadMarks,
  mode: ForeheadCandidatesMode,
): CandidateKey {
  if (mode.kind === 'solved' && mode.ownId === cardId) {
    return { look: 'own', status: '猜中', onPress: null };
  }
  if (panel.wrongIds.includes(cardId)) return { look: 'wrong', status: '猜错', onPress: null };
  const isExcluded = marks.excludedIds.has(cardId);
  if (mode.kind === 'solved') {
    return {
      look: isExcluded ? 'excluded' : 'normal',
      status: isExcluded ? '已排除' : '',
      onPress: null,
    };
  }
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

/** What a card's face shows; the face itself belongs to whoever draws the key or the plain card. */
function CandidateContent({ cardId, look }: { readonly cardId: string; readonly look: CardLook }) {
  return (
    <>
      <span className="forehead-card-picture">
        <ForeheadCardArt cardId={cardId} />
      </span>
      <span className="forehead-card-word">{getForeheadCard(cardId).name}</span>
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
      {look === 'own' && (
        <span className="forehead-card-mark" data-mark="own">
          <IconCheckmark aria-hidden />
          猜中
        </span>
      )}
    </>
  );
}

export function ForeheadCandidates({
  panel,
  marks,
  mode,
}: {
  readonly panel: ForeheadCardPanel;
  readonly marks: ForeheadMarks;
  readonly mode: ForeheadCandidatesMode;
}) {
  return (
    // role="list": Safari drops the list role of a list styled without markers.
    <ul className="forehead-grid" role="list">
      {panel.candidateIds.map((cardId) => {
        const { name } = getForeheadCard(cardId);
        const { look, status, onPress } = resolveCandidate(cardId, panel, marks, mode);
        if (mode.kind === 'solved') {
          return (
            <li key={cardId} className="forehead-cell" data-testid={TESTIDS.foreheadCard(cardId)}>
              <span className="card-face forehead-card" data-look={look}>
                <CandidateContent cardId={cardId} look={look} />
              </span>
              {look === 'excluded' && <span className="visually-hidden">{status}</span>}
            </li>
          );
        }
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
                <CandidateContent cardId={cardId} look={look} />
              </span>
            </Pressable>
          </li>
        );
      })}
    </ul>
  );
}
