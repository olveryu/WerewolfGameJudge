import { type RefObject, useLayoutEffect, useState } from 'react';

export type RoomArrangement = 'column' | 'split';

// Leave a usable board beside the minimum side column (tokens.css). In a stack reserve
// two touch rows below a 4:3 canvas or three rows of four seats.
const MIN_PANE_WIDTH = 300;
const STACK_CONTROLS_HEIGHT = 2 * 44;

function arrangement(width: number, height: number): RoomArrangement {
  return width >= 2 * MIN_PANE_WIDTH && height < (width * 3) / 4 + STACK_CONTROLS_HEIGHT
    ? 'split'
    : 'column';
}

// Observe the space the parent allocates, not a child whose size changes with the decision.
function useBoxChoice<T extends string | number>(
  ref: RefObject<HTMLElement | null>,
  choose: (width: number, height: number) => T,
  enabled: boolean,
): T {
  const [choice, setChoice] = useState(() => choose(0, 0));
  useLayoutEffect(() => {
    const box = ref.current;
    if (!enabled || !box) return;
    const measure = () => setChoice(choose(box.clientWidth, box.clientHeight));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, [ref, choose, enabled]);
  return enabled ? choice : choose(0, 0);
}

export function useRoomArrangement(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  return useBoxChoice(ref, arrangement, enabled);
}

// The grid has already paid the shell gutters. Keep room for names and 12px gaps.
function seatColumns(width: number) {
  if (width >= 6 * 112 + 5 * 12) return 6;
  if (width >= 5 * 104 + 4 * 12) return 5;
  return 4;
}

export function useSeatColumns(ref: RefObject<HTMLElement | null>, enabled: boolean) {
  return useBoxChoice(ref, seatColumns, enabled);
}
