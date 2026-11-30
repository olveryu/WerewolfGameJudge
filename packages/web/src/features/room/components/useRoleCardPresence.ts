import { useState } from 'react';

import { useOverlayContent } from '@/components/useOverlayContent';

/** What an identity-card modal hands to `RevealAnimationGate` and `RoleCardDialog`. */
export interface RoleCardPresence<T> {
  /** The open card, else the last one while it plays its exit; null once it has left. */
  readonly content: T | null;
  /** The gate's `visible`: the gate stays up while the card plays its exit. */
  readonly gateVisible: boolean;
  /** The card's `open`. */
  readonly cardOpen: boolean;
  readonly onExitComplete: () => void;
  /** The gate's `onPlayComplete`: the card is up from then on. */
  readonly onPlayComplete: () => void;
}

/**
 * The identity card is controlled like every overlay: closing keeps it mounted while its exit
 * plays. The reveal effect in front of it is not touched (it ends only when it has played), so the
 * gate stays visible through the exit only once the card is up; a card closed while its effect is
 * still playing leaves at once with the effect. `value` keeps its identity across renders, as for
 * `useOverlayContent`; `playsEffect` is whether the gate plays an effect before the card.
 */
export function useRoleCardPresence<T>(value: T | null, playsEffect: boolean): RoleCardPresence<T> {
  const overlay = useOverlayContent(value);
  const shown = overlay.content !== null;
  const [played, setPlayed] = useState(false);
  const [wasShown, setWasShown] = useState(shown);
  if (wasShown !== shown) {
    setWasShown(shown);
    if (!shown) setPlayed(false);
  }
  const isCardUp = !playsEffect || played;
  return {
    content: overlay.content,
    gateVisible: overlay.open || (shown && isCardUp),
    cardOpen: overlay.open,
    onExitComplete: overlay.onExitComplete,
    onPlayComplete: () => setPlayed(true),
  };
}
