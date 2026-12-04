/** Presentation only: confirmed rewards never depend on an animation callback or issue a draw. */
import { useEffect, useState } from 'react';

import type { DrawResultItem } from '@/features/gacha/services/gachaApi';

import type { TicketTab } from './components/TicketTabBar';

type DrawPhase = 'idle' | 'requesting' | 'animating' | 'results' | 'dismissed';

/** A multi-draw's pack, from the request (`results` null until confirmed) until 收下. */
export interface PackOpening {
  readonly drawType: TicketTab;
  readonly count: number;
  readonly results: readonly DrawResultItem[] | null;
  /** Shown again after 收下: the cards are landed from the start. */
  readonly reopened: boolean;
}

interface DrawPresentation {
  readonly phase: DrawPhase;
  readonly results: readonly DrawResultItem[];
  /** The draw's card count, known from the request (0 before any draw). */
  readonly count: number;
  /** One object per change, so the pack overlay can hold it while it leaves. */
  readonly opening: PackOpening;
}

const IDLE: DrawPresentation = {
  phase: 'idle',
  results: [],
  count: 0,
  opening: { drawType: 'normal', count: 0, results: null, reopened: false },
};

/**
 * Keeps result access separate from the authoritative transaction and the optional animation.
 * When animation stops being allowed (backgrounded, reduced motion) an animating single draw
 * shows its result at once, including a draw accepted by a callback captured before the change.
 * A multi-draw's pack waits for the user's own gesture in every case (`PackReveal` fades instead
 * of flying under reduced motion) and lands through `showResults`.
 */
export function useDrawPresentation(shouldAnimate: boolean, cancelAnimation: () => void) {
  const [presentation, setPresentation] = useState<DrawPresentation>(IDLE);
  if (!shouldAnimate && presentation.phase === 'animating' && presentation.count === 1) {
    setPresentation({ ...presentation, phase: 'results' });
  }

  useEffect(() => {
    if (!shouldAnimate) cancelAnimation();
  }, [shouldAnimate, cancelAnimation]);

  function begin(drawType: TicketTab, count: number) {
    if (count < 1) throw new Error(`[FAIL-FAST] A draw is at least one card, got ${count}`);
    setPresentation({
      phase: 'requesting',
      results: [],
      count,
      opening: { drawType, count, results: null, reopened: false },
    });
  }
  function accept(results: readonly DrawResultItem[]) {
    if (results.length === 0) throw new Error('Confirmed draw must contain rewards');
    setPresentation((current) => ({
      ...current,
      phase: current.count > 1 || shouldAnimate ? 'animating' : 'results',
      results,
      opening: { ...current.opening, results },
    }));
  }
  function showResults() {
    cancelAnimation();
    setPresentation((current) => {
      if (current.results.length === 0 || current.phase === 'results') return current;
      return {
        ...current,
        phase: 'results',
        opening:
          current.phase === 'dismissed' ? { ...current.opening, reopened: true } : current.opening,
      };
    });
  }
  function dismiss() {
    setPresentation((current) => ({ ...current, phase: 'dismissed' }));
  }
  function fail() {
    cancelAnimation();
    setPresentation(IDLE);
  }

  return { presentation, begin, accept, showResults, dismiss, fail };
}
