import './Badge.css';

import type { ReactNode } from 'react';

/**
 * Accent of a badge: a werewolf faction, a side of a two-camp game (`good`, `evil`), a team of a
 * two-team game (`teamA`, `teamB`), `muted` for a group outside the factions or a plain state, a
 * status (`success`, `warning`, `danger`), `self` for the viewer's own mark (solid primary),
 * `inverse` for a mark on a solid primary surface or `surface` for a mark laid over art (a seat
 * number on a portrait).
 */
export type BadgeTone =
  | 'wolf'
  | 'god'
  | 'villager'
  | 'third'
  | 'good'
  | 'evil'
  | 'teamA'
  | 'teamB'
  | 'muted'
  | 'success'
  | 'warning'
  | 'danger'
  | 'self'
  | 'inverse'
  | 'surface';

const STATUS_TONES: ReadonlySet<BadgeTone> = new Set(['success', 'warning', 'danger']);

/**
 * A small outlined label in its tone's color (role names, counts, states). A button when it has
 * an action; `showChevron` then marks it as opening something. A status tone leads with a dot,
 * and a status always carries its text: the color never speaks alone.
 */
export function Badge({
  tone,
  size = 'sm',
  onPress,
  showChevron = false,
  fill,
  title,
  children,
  'data-testid': testId,
}: {
  readonly tone: BadgeTone;
  /**
   * xs = a flat inline mark after a name (「你」「并列第 1」: small caption, no outline),
   * sm = caption font (board lists), md = secondary font (room).
   */
  readonly size?: 'xs' | 'sm' | 'md';
  /** `surface` for a banner, `paper` for an outline, `slip` and `brush` for compact and handwritten washes. */
  readonly fill?: 'surface' | 'paper' | 'slip' | 'brush';
  /** When provided, the badge is a button. */
  readonly onPress?: () => void;
  readonly showChevron?: boolean;
  /** A longer note on the label (the native tooltip). */
  readonly title?: string;
  readonly children: ReactNode;
  readonly 'data-testid'?: string;
}) {
  const dot = STATUS_TONES.has(tone) ? <span className="badge-dot" aria-hidden="true" /> : null;
  const chevron = showChevron ? (
    <span className="badge-chevron" aria-hidden="true">
      ›
    </span>
  ) : null;
  if (onPress === undefined) {
    return (
      <span
        className="badge"
        data-size={size}
        data-tone={tone}
        data-fill={fill}
        title={title}
        data-testid={testId}
      >
        {dot}
        {children}
        {chevron}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="badge"
      data-press
      data-size={size}
      data-tone={tone}
      data-fill={fill}
      title={title}
      onClick={onPress}
      data-testid={testId}
    >
      {dot}
      {children}
      {chevron}
    </button>
  );
}
