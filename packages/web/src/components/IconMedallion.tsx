import './IconMedallion.css';

import type { ReactNode } from 'react';

/**
 * The icon anchor of an icon tile (docs/DESIGN.md「层级」): one icon on a round tint, the first
 * thing the eye lands on in a grid of entries. `muted` is the tile that cannot be used now (its
 * lock). The medallion draws no box and no press: the tile around it owns its surface.
 */
export function IconMedallion({
  tone = 'primary',
  children,
}: {
  readonly tone?: 'primary' | 'muted';
  /** The icon (an `IonIcon`, or a `Spinner` while the tile's command runs). */
  readonly children: ReactNode;
}) {
  return (
    <span className="icon-medallion" data-tone={tone}>
      {children}
    </span>
  );
}
