/** In-place confirmation for game flows that confirm a choice they just collected (a picked seat). */
import { useCallback, useState } from 'react';

import { commandKeyPress } from '@/features/room/model/commandKeyPress';
import { log } from '@/utils/logger';

import type { RoomZoneInteraction } from '../model/RoomActionZone';

const zoneConfirmationLog = log.extend('ZoneConfirmation');

export interface ZoneConfirmationRequest {
  /** The step the question belongs to. */
  readonly context?: string;
  readonly title: string;
  readonly body?: string;
  readonly tone?: 'default' | 'danger';
  readonly confirmLabel: string;
  /** The `actionKey` the answer's room command submits with: its confirm key is busy meanwhile. */
  readonly actionKey: string;
  /**
   * Submits the answer's room command with `actionKey`. A rejection (an undelivered command the
   * submission already presented, `toastAndRethrow`) keeps the question for a retry.
   */
  readonly onConfirm: (actionKey: string) => Promise<unknown>;
  readonly onCancel?: () => void;
}

interface PendingConfirmation {
  readonly anchorKey: string;
  readonly request: ZoneConfirmationRequest;
}

/**
 * Holds one confirmation for the action zone. `anchorKey` names the context the question was asked
 * in (a round, a step): once it changes the question is dropped, never answered late. Its confirm
 * key submits a room command, so it is bound to the room's single-flight `submission`
 * (`commandKeyPress`): busy while its own command runs, held (with cancel) while another runs.
 */
export function useZoneConfirmation(
  anchorKey: string,
  submission: { readonly isSubmitting: boolean; readonly pendingActionKey: string | null },
): {
  readonly interaction: RoomZoneInteraction | null;
  readonly ask: (request: ZoneConfirmationRequest) => void;
  readonly clear: () => void;
} {
  const [pending, setPending] = useState<PendingConfirmation | null>(null);
  const current = pending !== null && pending.anchorKey === anchorKey ? pending : null;
  if (pending !== null && current === null) setPending(null);
  const clear = useCallback(() => setPending(null), []);
  const ask = useCallback(
    (request: ZoneConfirmationRequest) => setPending({ anchorKey, request }),
    [anchorKey],
  );
  if (current === null) return { interaction: null, ask, clear };
  const { request } = current;
  const confirmKey = commandKeyPress(submission, request.actionKey, (actionKey) =>
    request.onConfirm(actionKey).then(
      () => setPending((latest) => (latest?.request === request ? null : latest)),
      (error: unknown) => {
        zoneConfirmationLog.warn('zone confirmation not delivered; kept for a retry', {
          title: request.title,
          actionKey,
          error,
        });
      },
    ),
  );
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
      confirmKey,
      onCancel: () => {
        setPending(null);
        request.onCancel?.();
      },
    },
  };
}
