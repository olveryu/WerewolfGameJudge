/**
 * The look of the top pack on the gacha page's stack. The page holds it, so the pack keeps its
 * look from the stack into the opening and when it is shown again (查看刚才的卡包).
 */
import type { PackType } from '@game-judge/game-engine/product/rewards';
import { useEffect, useState } from 'react';

import { type PackLook, pickPackLook, retirePackLook, upcomingPackLook } from './packLook';

export interface StackLook {
  /** The look the top pack of the pool on screen wears. */
  readonly look: PackLook;
  /** The page shows `packType`'s pool: its top pack is drawn a fresh look. */
  readonly show: (packType: PackType) => void;
  /**
   * A pack of `packType` is being opened, and this is the look it wears. It is the top pack when it
   * is of the pool on screen: it takes the top pack's look, and the stack's next pack is drawn a
   * fresh one. A pack of the other pool (a recovered open) is drawn a fresh look of its own.
   */
  readonly take: (packType: PackType) => PackLook;
}

/**
 * The page opens on `initialPackType`'s upcoming look, the one the entry pages warmed
 * (`useWarmGachaPage`), so the push does not wait on its portrait. It retires that look once shown:
 * a page rendered from then on (the one this page returns to, or pushes) warms the next visit's.
 */
export function useStackLook(initialPackType: PackType): StackLook {
  const [look, setLook] = useState<PackLook>(() => upcomingPackLook(initialPackType));
  const [entryLook] = useState(look);
  useEffect(() => {
    retirePackLook(entryLook);
  }, [entryLook]);

  return {
    look,
    show: (shown) => setLook(pickPackLook(shown)),
    take: (opened) => {
      if (look.packType !== opened) return pickPackLook(opened);
      setLook(pickPackLook(opened));
      return look;
    },
  };
}
