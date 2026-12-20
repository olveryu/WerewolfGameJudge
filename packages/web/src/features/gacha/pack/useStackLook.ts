/**
 * The look of each pool's top pack on the gacha page's stack. The page holds them, so a pack opens
 * in the look the stack showed, and the stack keeps that look until the pack is the player's.
 */
import type { PackType } from '@game-judge/game-engine/product/rewards';
import { useEffect, useMemo, useState } from 'react';

import { useWarmImages } from '@/utils/useWarmImages';

import { type PackLook, pickPackLook, retirePackLook, upcomingPackLook } from './packLook';
import { ENTRY_PACK_TYPE } from './useWarmGachaPage';

export interface StackLook {
  /** The look `packType`'s top pack wears: the stack shows it and the pack opens in it. */
  readonly lookOf: (packType: PackType) => PackLook;
  /**
   * `packType`'s top pack is the player's (its open request was confirmed): it has left the stack,
   * and the next pack wears a fresh look. Until then the top pack keeps its look, so a failed open
   * leaves the stack as it was.
   */
  readonly retire: (packType: PackType) => void;
}

/** A pool's first top look: the entry pool's is the one the entry pages warmed. */
function firstLook(packType: PackType, entryLook: PackLook): PackLook {
  return packType === ENTRY_PACK_TYPE ? entryLook : pickPackLook(packType);
}

/**
 * The entry pool starts on its upcoming look, the one the entry pages warmed (`useWarmGachaPage`),
 * so the push does not wait on its portrait. That look stops being the upcoming one once shown: a
 * page rendered from then on (the one this page returns to, or pushes) warms the next visit's.
 *
 * The top looks of `warmPools` (the pools a pack can be opened from) stay warmed, a fresh one as
 * soon as it is drawn, so switching pools, opening a pack and the stack's next pack never wait on
 * a portrait.
 */
export function useStackLook(warmPools: readonly PackType[]): StackLook {
  const [entryLook] = useState<PackLook>(() => upcomingPackLook(ENTRY_PACK_TYPE));
  const [looks, setLooks] = useState<Readonly<Record<PackType, PackLook>>>(() => ({
    normal: firstLook('normal', entryLook),
    golden: firstLook('golden', entryLook),
  }));
  useEffect(() => {
    retirePackLook(entryLook);
  }, [entryLook]);

  const portraits = useMemo(
    () => warmPools.map((packType) => looks[packType].portrait.url),
    [looks, warmPools],
  );
  useWarmImages(portraits, 'pack stack');

  return {
    lookOf: (packType) => looks[packType],
    retire: (packType) =>
      setLooks((current) => ({ ...current, [packType]: pickPackLook(packType) })),
  };
}
