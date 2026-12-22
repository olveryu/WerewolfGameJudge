/**
 * Presentation of a run of packs opened one after another. Presentation only: every pack is
 * granted by its own confirmed request, never by an animation callback.
 */
import { useRef, useState } from 'react';

import { type PackLook, pickPackLook } from '@/features/gacha/pack/packLook';
import type { GachaOpenResponse, PackType } from '@/features/gacha/services/gachaApi';
import { gachaLog } from '@/utils/logger';

/** One run: `planned` packs asked for (「开 1 包」 or 「连开 n 包」), `opened` confirmed so far. */
export interface PackChain {
  /** Distinguishes runs, so a new run's overlay never reuses the last one's. */
  readonly id: number;
  readonly packType: PackType;
  readonly planned: number;
  /**
   * Each planned pack's look, by its place in the run, fixed when the run starts: the first is the
   * look of the pack the player opened, the rest are drawn fresh. A look is only the bag's print,
   * never a hint of what is inside, so the next pack's can be warmed before it is opened.
   */
  readonly looks: readonly PackLook[];
  readonly opened: readonly GachaOpenResponse[];
}

/** The look of the pack at `index` in `chain`. */
export function packLookAt(chain: PackChain, index: number): PackLook {
  const look = chain.looks[index];
  if (look === undefined) {
    throw new Error(`[FAIL-FAST] pack chain ${chain.id} has no pack ${index} of ${chain.planned}`);
  }
  return look;
}

/**
 * - `pack`: the pack at `index` is on screen; `pack` is null until its request is confirmed, and
 *   `landed` turns true when its cards have landed.
 * - `summary`: the run's summary (two or more packs opened).
 * - `review`: a one-pack run shown again with its cards landed.
 * - `dismissed`: the run was taken; 「查看刚才的卡包」 can reopen it.
 */
export type PackChainView =
  | { readonly phase: 'idle' }
  | {
      readonly phase: 'pack';
      readonly chain: PackChain;
      readonly index: number;
      readonly pack: GachaOpenResponse | null;
      readonly landed: boolean;
    }
  | { readonly phase: 'summary'; readonly chain: PackChain }
  | { readonly phase: 'review'; readonly chain: PackChain }
  | { readonly phase: 'dismissed'; readonly chain: PackChain };

const IDLE: PackChainView = { phase: 'idle' };

function misuse(action: string, view: PackChainView): never {
  throw new Error(`[FAIL-FAST] pack chain: ${action} while ${view.phase}`);
}

/** Totals a run reports when it ends, and the summary shows. */
function chainTotals(chain: PackChain): {
  readonly newCount: number;
  readonly shards: number;
} {
  let newCount = 0;
  let shards = 0;
  for (const pack of chain.opened) {
    shards += pack.totalShardsAwarded;
    for (const card of pack.cards) if (card.isNew) newCount += 1;
  }
  return { newCount, shards };
}

/**
 * One run at a time. Every transition reads the latest view (a request's callback can outlive the
 * render that started it) and fails fast when it does not apply: the pack's own landing is the only
 * landing source, and nothing ends a pack before its request is confirmed.
 */
export function usePackChain() {
  const [view, setView] = useState<PackChainView>(IDLE);
  const viewRef = useRef<PackChainView>(IDLE);
  const nextId = useRef(1);

  function commit(next: PackChainView): void {
    viewRef.current = next;
    setView(next);
  }

  /** Ends the run with the packs opened so far: two or more get the summary. */
  function finish(chain: PackChain): void {
    if (chain.opened.length === 0) {
      commit(IDLE);
      return;
    }
    gachaLog.info('pack chain finished', {
      packType: chain.packType,
      opened: chain.opened.length,
      planned: chain.planned,
      ...chainTotals(chain),
    });
    commit({ phase: chain.opened.length >= 2 ? 'summary' : 'dismissed', chain });
  }

  /** A new run whose first pack wears `firstLook`; its first request starts with it. */
  function start(firstLook: PackLook, planned: number): void {
    const current = viewRef.current;
    if (current.phase !== 'idle' && current.phase !== 'dismissed') misuse('start', current);
    if (!Number.isInteger(planned) || planned < 1) {
      throw new Error(`[FAIL-FAST] pack chain: a run opens at least one pack, got ${planned}`);
    }
    const { packType } = firstLook;
    const looks = [firstLook, ...Array.from({ length: planned - 1 }, () => pickPackLook(packType))];
    const chain: PackChain = { id: nextId.current++, packType, planned, looks, opened: [] };
    commit({ phase: 'pack', chain, index: 0, pack: null, landed: false });
  }

  /** The current pack's request was confirmed. */
  function accept(pack: GachaOpenResponse): void {
    const current = viewRef.current;
    if (current.phase !== 'pack' || current.pack !== null) misuse('accept', current);
    if (pack.packType !== current.chain.packType) {
      throw new Error(
        `[FAIL-FAST] pack chain: a ${current.chain.packType} run got a ${pack.packType} pack`,
      );
    }
    const chain = { ...current.chain, opened: [...current.chain.opened, pack] };
    commit({ ...current, chain, pack });
  }

  /** The current pack's cards have landed. */
  function land(): void {
    const current = viewRef.current;
    if (current.phase !== 'pack' || current.pack === null || current.landed)
      misuse('land', current);
    commit({ ...current, landed: true });
  }

  /** 「下一包」: the next pack of the run; its request starts with it. */
  function next(): void {
    const current = viewRef.current;
    if (current.phase !== 'pack' || !current.landed) misuse('next', current);
    if (current.chain.opened.length >= current.chain.planned) misuse('next past the run', current);
    commit({
      phase: 'pack',
      chain: current.chain,
      index: current.index + 1,
      pack: null,
      landed: false,
    });
  }

  /** 「收下」 / 「先收下」 / 「查看汇总」 or closing a confirmed pack: ends the run, or closes its summary or review. */
  function take(): void {
    const current = viewRef.current;
    if (current.phase === 'pack') {
      // A confirmed pack is the player's whether or not its cards have finished landing.
      if (current.pack === null) misuse('take before the pack is confirmed', current);
      finish(current.chain);
      return;
    }
    if (current.phase === 'summary' || current.phase === 'review') {
      commit({ phase: 'dismissed', chain: current.chain });
      return;
    }
    misuse('take', current);
  }

  /** The current pack's request failed: the run ends with the packs already opened. */
  function fail(): void {
    const current = viewRef.current;
    if (current.phase !== 'pack' || current.pack !== null) misuse('fail', current);
    finish(current.chain);
  }

  /** 「查看刚才的卡包」: the taken run again, cards landed. */
  function reopen(): void {
    const current = viewRef.current;
    if (current.phase !== 'dismissed') misuse('reopen', current);
    commit({
      phase: current.chain.opened.length >= 2 ? 'summary' : 'review',
      chain: current.chain,
    });
  }

  return { view, start, accept, land, next, take, fail, reopen };
}
