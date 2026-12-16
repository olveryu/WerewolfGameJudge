/**
 * The gacha page's stack of unopened packs (plan §4.1, direction A): the front pack is the same
 * bag the opening tears (`PackBag`), with up to two more fanned behind it and the count on its
 * corner. It only shows what is waiting; the keys below open it.
 */
import './PackReveal.css';

import type { PackType } from '@game-judge/game-engine/product/rewards';
import type { ReactNode } from 'react';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { applyPackPalette } from '@/features/gacha/gachaPalette';

import { applyPackLook, PackPrint, PackSkin } from './PackBag';
import { type PackLook, retirePackLook, upcomingPackLook } from './packLook';

/** Packs drawn behind the front one, at most. */
const BEHIND_MAX = 2;

function PackShape({
  look,
  depth,
  children,
}: {
  readonly look: PackLook;
  /** 0 in front; 1, 2 fanned out behind it. */
  readonly depth: number;
  readonly children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current === null) throw new Error('[FAIL-FAST] Stacked pack is not mounted');
    applyPackLook(ref.current, look);
  }, [look]);
  return (
    <div
      ref={ref}
      className="pack pack-stacked"
      data-pack-type={look.packType}
      data-palette={look.palette}
      data-depth={depth}
    >
      {children}
    </div>
  );
}

export function PackStack({
  packType,
  count,
}: {
  readonly packType: PackType;
  readonly count: number;
}) {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`[FAIL-FAST] A pack stack holds at least one pack, got ${count}`);
  }
  const gradientId = useId();
  const stageRef = useRef<HTMLDivElement>(null);
  // Picked once per pool shown: a look is only the bag's print, never a hint of what is inside.
  // It is the upcoming look the entry pages warmed, so the page push does not wait on its portrait.
  // Taking it retires it at once: a page rendered from here on (the one this page returns to, or
  // pushes) draws and warms the next look, which the next stack shows.
  const [look] = useState<PackLook>(() => upcomingPackLook(packType));
  useEffect(() => {
    retirePackLook(look);
  }, [look]);
  useLayoutEffect(() => {
    if (stageRef.current === null) throw new Error('[FAIL-FAST] Pack stack is not mounted');
    applyPackPalette(stageRef.current);
  }, []);
  const behind = Math.min(count - 1, BEHIND_MAX);

  return (
    <div className="pack-stack" aria-hidden>
      <div ref={stageRef} className="pack-stage pack-stack-stage">
        {Array.from({ length: behind }, (_, index) => behind - index).map((depth) => (
          <PackShape key={depth} look={look} depth={depth}>
            <div className="pack-bag">
              <PackSkin />
            </div>
          </PackShape>
        ))}
        <PackShape look={look} depth={0}>
          <div className="pack-bag">
            <PackSkin />
          </div>
          <PackPrint look={look} gradientId={gradientId} />
          <span className="pack-stack-count">×{count}</span>
        </PackShape>
      </div>
    </div>
  );
}
