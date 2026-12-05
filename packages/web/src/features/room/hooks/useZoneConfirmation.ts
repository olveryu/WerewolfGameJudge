/** In-place confirmation for game flows that confirm a choice they just collected (a picked seat). */
import { useCallback, useState } from 'react';

import { useKeyGroup } from '@/components/useKeyGroup';

import type { RoomZoneInteraction } from '../model/RoomActionZone';

export interface ZoneConfirmationRequest {
  /** The step the question belongs to. */
  readonly context?: string;
  readonly title: string;
  readonly body?: string;
  readonly tone?: 'default' | 'danger';
  readonly confirmLabel: string;
  readonly onConfirm: () => void | Promise<void>;
  readonly onCancel?: () => void;
}

interface PendingConfirmation {
  readonly anchorKey: string;
  readonly request: ZoneConfirmationRequest;
}

/**
 * Holds one confirmation for the action zone. `anchorKey` names the context the question was asked
 * in (a round, a step): once it changes the question is dropped, never answered late. Its confirm
 * key is a shared key group's (useKeyGroup): busy while the answer runs, cancel held meanwhile.
 */
export function useZoneConfirmation(anchorKey: string): {
  readonly interaction: RoomZoneInteraction | null;
  readonly ask: (request: ZoneConfirmationRequest) => void;
  readonly clear: () => void;
} {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const keys = useKeyGroup<'confirm'>('区域确认');
  const current = pending !== null && pending.anchorKey === anchorKey ? pending : null;
  if (pending !== null && current === null) setPending(null);
  const clear = useCallback(() => setPending(null), []);
  const ask = useCallback(
    (request: ZoneConfirmationRequest) => setPending({ anchorKey, request }),
    [anchorKey],
  );
  if (current === null) return { interaction: null, ask, clear };
  const { request } = current;
  const confirmKey = keys.key('confirm', request.confirmLabel, async () => {
    await request.onConfirm();
    setPending((latest) => (latest?.request === request ? null : latest));
  });
  return {
    ask,
    clear,
    interaction: {
      kind: 'confirm',
      // Its callers (a day power, the guesser's pick) are not a role's night step.
      portrait: null,
      context: request.context ?? null,
      title: request.title,
      body: request.body ?? null,
      tone: request.tone ?? 'default',
      confirmLabel: request.confirmLabel,
      isSubmitting: keys.pending !== null,
      onCancel: () => {
        setPending(null);
        request.onCancel?.();
      },
      onConfirm: confirmKey.onClick,
    },
  };
}
