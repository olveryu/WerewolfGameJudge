/** Presentation only: confirmed rewards never depend on an animation callback or issue a draw. */
import { useEffect, useState } from 'react';

import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import { gachaLog } from '@/utils/logger';

import type { TicketTab } from './components/TicketTabBar';

/** A draw from its request (`results` null until confirmed) until the next draw. */
export interface PackOpening {
  readonly drawType: TicketTab;
  /** The draw's card count, known from the request. */
  readonly count: number;
  readonly results: readonly DrawResultItem[] | null;
  /** Shown again after 收下: the cards are landed from the start. */
  readonly reopened: boolean;
}

/** A confirmed draw: its results are in. */
interface ConfirmedOpening extends PackOpening {
  readonly results: readonly DrawResultItem[];
}

/**
 * One draw at a time; `opening` is the draw's only record (one object per change, so the pack
 * overlay can hold it while it leaves).
 */
type DrawPresentation =
  | { readonly phase: 'idle' }
  | { readonly phase: 'requesting'; readonly opening: PackOpening }
  | {
      readonly phase: 'animating' | 'results' | 'dismissed';
      readonly opening: ConfirmedOpening;
    };

const IDLE: DrawPresentation = { phase: 'idle' };

/**
 * Keeps result access separate from the authoritative transaction and the optional animation.
 * When animation stops being allowed (backgrounded, reduced motion) an animating single draw
 * shows its result at once, including a draw accepted by a callback captured before the change.
 * A multi-draw's pack waits for the user's own gesture in every case (`PackReveal` fades instead
 * of flying under reduced motion) and lands through `land`. Landing (the animation finished or
 * was skipped) and reopening (the user asks to see a dismissed draw again) are separate
 * transitions, so a late landing can never reopen a pack the user has closed.
 */
export function useDrawPresentation(shouldAnimate: boolean, cancelAnimation: () => void) {
  const [presentation, setPresentation] = useState<DrawPresentation>(IDLE);
  if (!shouldAnimate && presentation.phase === 'animating' && presentation.opening.count === 1) {
    setPresentation({ ...presentation, phase: 'results' });
  }

  useEffect(() => {
    if (!shouldAnimate) cancelAnimation();
  }, [shouldAnimate, cancelAnimation]);

  function begin(drawType: TicketTab, count: number) {
    if (count < 1) throw new Error(`[FAIL-FAST] A draw is at least one card, got ${count}`);
    setPresentation({
      phase: 'requesting',
      opening: { drawType, count, results: null, reopened: false },
    });
  }
  function accept(results: readonly DrawResultItem[]) {
    if (results.length === 0) throw new Error('Confirmed draw must contain rewards');
    setPresentation((current) => {
      if (current.phase !== 'requesting') {
        throw new Error(`[FAIL-FAST] A draw was confirmed while ${current.phase}`);
      }
      return {
        phase: current.opening.count > 1 || shouldAnimate ? 'animating' : 'results',
        opening: { ...current.opening, results },
      };
    });
  }
  /** The animation finished or was skipped: the confirmed draw's results show. */
  function land() {
    cancelAnimation();
    setPresentation((current) => {
      if (current.phase === 'animating') return { ...current, phase: 'results' };
      if (current.phase === 'results') {
        // The skip key and the animation's own end can both report one landing.
        gachaLog.warn('draw landed twice', { count: current.opening.count });
        return current;
      }
      throw new Error(`[FAIL-FAST] A draw landed while ${current.phase}`);
    });
  }
  /** The user asks to see a dismissed draw again: its cards are landed from the start. */
  function reopen() {
    setPresentation((current) => {
      if (current.phase !== 'dismissed') {
        throw new Error(`[FAIL-FAST] Only a dismissed draw reopens, not one ${current.phase}`);
      }
      return { phase: 'results', opening: { ...current.opening, reopened: true } };
    });
  }
  function dismiss() {
    setPresentation((current) => {
      if (current.phase === 'idle' || current.phase === 'requesting') {
        throw new Error(`[FAIL-FAST] Nothing to dismiss while ${current.phase}`);
      }
      return { ...current, phase: 'dismissed' };
    });
  }
  function fail() {
    cancelAnimation();
    setPresentation(IDLE);
  }

  return { presentation, begin, accept, land, reopen, dismiss, fail };
}
