import './IconMedallion.css';

import type { ReactNode } from 'react';

/**
 * The medallion's tint: `primary` by default; `category-round` and `category-host` mark the room
 * menu's 本局 and 主持 entries (docs/DESIGN.md「Room menu」); `muted` the tile that cannot be used now.
 */
export type IconMedallionTone = 'primary' | 'category-round' | 'category-host' | 'muted';

/**
 * The icon anchor of an icon tile (docs/DESIGN.md「层级」): one icon on a round tint, the first
 * thing the eye lands on in a grid of entries. The medallion draws no box and no press: the tile
 * around it owns its surface.
 */
export function IconMedallion({
  tone = 'primary',
  children,
}: {
  readonly tone?: IconMedallionTone;
  /** The icon (an `IonIcon`, or a `Spinner` while the tile's command runs). */
  readonly children: ReactNode;
}) {
  return (
    <span className="icon-medallion" data-tone={tone}>
      {children}
    </span>
  );
}
