import { useLayoutEffect, useState } from 'react';

import type { DrawingDraft } from '@/features/drawing/model/drawing';

import { openLocalWork } from '../services/localWork';

/** The caller remounts the editor for every task and acting seat. */
export function useLocalDrawing(scope: string, seat: number | null, allowEmpty: boolean) {
  const [slot] = useState(() => {
    if (seat === null) return;
    const local = openLocalWork(scope, seat, { kind: 'drawing', elements: [] }, allowEmpty);
    if (local.initial.kind !== 'drawing') throw new Error('Expected local drawing');
    return {
      start: local.start,
      initial: { elements: local.initial.elements, redoElements: [] },
      save: (draft: DrawingDraft) => local.save({ kind: 'drawing', elements: draft.elements }),
    };
  });
  useLayoutEffect(() => slot?.start(), [slot]);
  return slot;
}

export function useLocalText(scope: string, seat: number | null, allowEmpty: boolean) {
  const [slot] = useState(() => {
    if (seat === null) return;
    const local = openLocalWork(scope, seat, { kind: 'text', text: '' }, allowEmpty);
    if (local.initial.kind !== 'text') throw new Error('Expected local text');
    return { ...local, initial: local.initial };
  });
  useLayoutEffect(() => slot?.start(), [slot]);
  return slot;
}
