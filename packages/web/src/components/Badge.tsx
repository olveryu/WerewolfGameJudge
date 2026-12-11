import './Badge.css';

import type { ReactNode } from 'react';

/**
 * Accent of a badge: a faction, `muted` for a group outside the factions or a plain state, or a
 * status (`success`, `warning`, `danger`).
 */
export type BadgeTone =
  'wolf' | 'god' | 'villager' | 'third' | 'muted' | 'success' | 'warning' | 'danger';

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
  title,
  children,
  'data-testid': testId,
}: {
  readonly tone: BadgeTone;
  /** sm = caption font (board lists), md = secondary font (room). */
  readonly size?: 'sm' | 'md';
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
      <span className="badge" data-size={size} data-tone={tone} title={title} data-testid={testId}>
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
