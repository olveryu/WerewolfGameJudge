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
  quiet = false,
  children,
}: {
  readonly tone?: IconMedallionTone;
  /**
   * A lighter tint and a smaller icon, for tiles that sit below a page's larger keys (Home's tool
   * tiles), so the medallions do not out-weigh them.
   */
  readonly quiet?: boolean;
  /** The icon (an `IonIcon`, or a `Spinner` while the tile's command runs). */
  readonly children: ReactNode;
}) {
  return (
    <span className="icon-medallion" data-tone={tone} data-quiet={quiet}>
      {children}
    </span>
  );
}
