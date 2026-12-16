import './CardFace.css';
import './IconTile.css';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { IconMedallion, type IconMedallionTone } from './IconMedallion';
import type { KeyPressProps } from './keyGroup';
import { Pressable, PressableLink } from './Pressable';

/**
 * Where the tile sits: `stacked` and `inline` the room menu's shapes (layoutRoomMenu: icon over
 * label, or beside it alone on its line), `tall` one of a few entries in a row on a page (Home).
 */
export type IconTileShape = 'stacked' | 'inline' | 'tall';

type IconTileButtonProps = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  'disabled' | 'aria-disabled' | 'aria-describedby' | 'aria-haspopup'
> &
  KeyPressProps<() => void> & { readonly to?: never; readonly 'data-testid'?: string };

/** The link form: a tile that goes to another page (`to`, a router path). */
interface IconTileLinkProps {
  readonly to: string;
  readonly 'data-testid'?: string;
}

/**
 * An icon tile key (docs/DESIGN.md「层级」): an icon on its medallion over a label, on the shared
 * card face, filling its cell. An open key (`onClick`), a submit key (`submit`), or a link to
 * another page (`to`); every form wears the same face. The room menu's entries and Home's tool
 * tiles.
 */
export function IconTile({
  icon,
  tone = 'primary',
  mark,
  label,
  reason,
  available = true,
  shape,
  ...target
}: (IconTileButtonProps | IconTileLinkProps) & {
  /** The icon (an `IonIcon`, or a `Spinner` while the tile's command runs). */
  readonly icon: ReactNode;
  readonly tone?: IconMedallionTone;
  /** A count or dot on the medallion's corner (it reads `--pack-badge-*` for its place). */
  readonly mark?: ReactNode;
  /** The tile's name; may carry visually hidden text the mark stands for. */
  readonly label: ReactNode;
  /**
   * The line under the label: why the tile cannot be used now, or a state worth saying. With
   * `describes`, the line is kept out of the tile's name and its key points `aria-describedby`
   * at that id instead.
   */
  readonly reason?: { readonly text: string; readonly describes?: string };
  /** False: drawn unavailable, flat and muted (a locked or busy room-menu tile). */
  readonly available?: boolean;
  readonly shape: IconTileShape;
}) {
  const face = (
    <span className="card-face icon-tile" data-available={available} data-shape={shape}>
      <span className="icon-tile-medal">
        {/* On a page (`tall`) the tiles sit below larger keys: their medallions step back. */}
        <IconMedallion tone={tone} quiet={shape === 'tall'}>
          {icon}
        </IconMedallion>
        {mark}
      </span>
      <span className="icon-tile-label">{label}</span>
      {reason !== undefined && (
        <span
          id={reason.describes}
          className="icon-tile-reason"
          aria-hidden={reason.describes === undefined ? undefined : true}
        >
          {reason.text}
        </span>
      )}
    </span>
  );
  if (target.to !== undefined) {
    return (
      <PressableLink
        to={target.to}
        data-testid={target['data-testid']}
        fullWidth
        pressFeedback="face"
      >
        {face}
      </PressableLink>
    );
  }
  return (
    <Pressable {...target} fullWidth pressFeedback="face">
      {face}
    </Pressable>
  );
}
