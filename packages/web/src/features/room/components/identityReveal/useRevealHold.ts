import { useMemo } from 'react';

import { type OverlayContent, useOverlayContent } from '@/components/useOverlayContent';

/** The identity a reveal shows and the seat it belongs to, held together through the exit. */
export interface RevealHeld<TKey> {
  readonly key: TKey;
  readonly seat: number;
}

/**
 * Holds what an open identity reveal shows while its exit plays: the identity key and the
 * effective seat both clear when the card closes (a seat or deal change), so the reveal leaves
 * showing the identity it showed. Render `IdentityRevealDialog` only while `content` is set; the
 * card is open while the viewing is open on a seat with an identity.
 */
export function useRevealHold<TKey>(
  isOpen: boolean,
  key: TKey | null,
  seat: number | null,
): OverlayContent<RevealHeld<TKey>> {
  const value = useMemo(
    () => (isOpen && key !== null && seat !== null ? { key, seat } : null),
    [isOpen, key, seat],
  );
  return useOverlayContent(value);
}
