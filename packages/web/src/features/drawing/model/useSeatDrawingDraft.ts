import { useState } from 'react';

import {
  type DrawingDraft,
  type DrawingDraftAction,
  type DrawingElement,
  EMPTY_DRAWING_DRAFT,
  reduceDrawingDraft,
} from './drawing';

export type DrawingTaskInput = string | DrawingDraft;

export function useSeatDrawingDraft<T extends number | null>(
  inputs: {
    get(seat: T): DrawingTaskInput | undefined;
    set(seat: T, value: DrawingTaskInput): void;
  },
  seat: T,
) {
  const [draft, setDraft] = useState(() => {
    const input = inputs.get(seat);
    if (typeof input === 'string') throw new Error('[FAIL-FAST] Expected drawing input');
    return input ?? EMPTY_DRAWING_DRAFT;
  });

  const updateDraft = (action: DrawingDraftAction): void => {
    const next = reduceDrawingDraft(draft, action);
    inputs.set(seat, next);
    setDraft(next);
  };

  const persistElement = (element: DrawingElement): void => {
    inputs.set(seat, reduceDrawingDraft(draft, { type: 'element.add', element }));
  };

  return { draft, updateDraft, persistElement };
}
