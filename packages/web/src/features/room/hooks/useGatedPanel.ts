/**
 * A room panel the viewer opens only while its gate holds (警长投票 while the viewer may vote, a
 * round's record while one has settled). The panel shows while the viewer wants it and the gate
 * holds; once the gate drops (a reveal, a restart) the wish resets, so the panel never reopens on
 * its own when a later gate opens. That reset adjusts state during render, as React documents for
 * state that follows a prop; the report of it is a side effect and runs in an effect, once per
 * commit that closed the panel.
 *
 * The key that opens a gated panel is projected from the same gate in the same render, so `open`
 * with the gate closed is a projection bug: it fails fast as a room invariant naming the game,
 * phase and key, alike for every gated panel.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { roomInvariantError, type RoomInvariantScope } from '../model/roomInvariant';
import { usePickerLifetime } from './usePickerLifetime';

export interface GatedPanel {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

export function useGatedPanel(input: {
  readonly isGateOpen: boolean;
  readonly decisionId?: string;
  /** The game and phase the panel belongs to, named by the invariant a closed-gate open raises. */
  readonly scope: Pick<RoomInvariantScope, 'gameType' | 'phase'>;
  /** The key of the action that opens the panel. */
  readonly actionKey: string;
  /** Runs after the commit in which the gate closed the open panel: the caller logs it. */
  readonly onClosedByGate: () => void;
}): GatedPanel {
  const gate = input.isGateOpen ? (input.decisionId ?? input.actionKey) : null;
  const { openingKey, isCurrentPicker } = usePickerLifetime(gate);
  const [requested, setRequested] = useState<{ openingKey: number } | null>(null);
  const isOpen = gate !== null && requested?.openingKey === openingKey;
  if (requested !== null && !isOpen) setRequested(null);

  const previous = useRef<string | null>(null);
  const reportClosedByGate = useEffectEvent(input.onClosedByGate);
  useEffect(() => {
    if (previous.current !== null && previous.current !== gate) reportClosedByGate();
    previous.current = isOpen ? gate : null;
  }, [isOpen, gate]);

  return {
    isOpen,
    open: () => {
      if (!input.isGateOpen) {
        throw roomInvariantError(
          'Gated panel opened while its gate is closed',
          { ...input.scope, step: null },
          'gated-panel-open',
          [input.actionKey],
        );
      }
      if (isCurrentPicker()) setRequested((current) => current ?? { openingKey });
    },
    close: () => {
      if (isCurrentPicker()) setRequested((current) => (current === requested ? null : current));
    },
  };
}
