/**
 * A room panel the viewer opens only while its gate holds (警长投票 while the viewer may vote, a
 * round's record while one has settled). The panel shows while the viewer wants it and the gate
 * holds; once the gate drops (a reveal, a restart) the wish resets, so the panel never reopens on
 * its own when a later gate opens. That reset adjusts state during render, as React documents for
 * state that follows a prop; the report of it is a side effect and runs in an effect, once per
 * commit that closed the panel.
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';

export interface GatedPanel {
  readonly isOpen: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

export function useGatedPanel(input: {
  readonly isGateOpen: boolean;
  /** Runs after the commit in which the gate closed the open panel: the caller logs it. */
  readonly onClosedByGate: () => void;
}): GatedPanel {
  const [wantsOpen, setWantsOpen] = useState(false);
  if (wantsOpen && !input.isGateOpen) setWantsOpen(false);
  const isOpen = wantsOpen && input.isGateOpen;

  const wasOpen = useRef(false);
  const reportClosedByGate = useEffectEvent(input.onClosedByGate);
  useEffect(() => {
    if (wasOpen.current && !isOpen && !input.isGateOpen) reportClosedByGate();
    wasOpen.current = isOpen;
  }, [isOpen, input.isGateOpen]);

  return {
    isOpen,
    open: () => setWantsOpen(true),
    close: () => setWantsOpen(false),
  };
}
