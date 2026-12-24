/**
 * The gacha page's stack of unopened packs (plan §4.1, direction A): the front pack is the same
 * bag the opening tears (`PackBag`), with up to two more fanned behind it and the count on its
 * corner. It only shows what is waiting; the keys below open it.
 */
import './PackReveal.css';

import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';

import { applyPackPalette } from '@/features/gacha/gachaPalette';

import { PackPrint, PackSkin } from './PackBag';
import type { PackLook } from './packLook';
import { SEALED_PACK_CLIP } from './packTear';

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
  return (
    <div className="pack pack-stacked" data-pack-type={look.packType} data-depth={depth}>
      {children}
    </div>
  );
}

export function PackStack({
  look,
  count,
}: {
  /** The top pack's look, held by the page (`useStackLook`): the opening shows the same bag. */
  readonly look: PackLook;
  readonly count: number;
}) {
  if (!Number.isInteger(count) || count < 1) {
    throw new Error(`[FAIL-FAST] A pack stack holds at least one pack, got ${count}`);
  }
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (stageRef.current === null) throw new Error('[FAIL-FAST] Pack stack is not mounted');
    applyPackPalette(stageRef.current);
    stageRef.current.style.setProperty('--pack-bag-clip', SEALED_PACK_CLIP);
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
          <PackPrint look={look} />
          <span className="pack-stack-count">×{count}</span>
        </PackShape>
      </div>
    </div>
  );
}
