/** One entry of a relay gallery's chain: the step dot on a rail, the content and its byline. */

import './GalleryRelayEntry.css';

import type { ReactNode } from 'react';

import IconPersonOutline from '~icons/ion/person-outline';

/**
 * One relay step of a gallery chain: its step number in a dot on the chain's rail, the game's
 * content, and a byline with the author and an optional caption. The game supplies only
 * `content`. The rail reaches the next entry across the list gap its host defines as
 * `--gallery-album-gap` (`GalleryAlbumStage`); use it only inside that list. The step and author
 * are one visually hidden line read before the content; the article itself carries no name.
 */
export function GalleryRelayEntry({
  step,
  stepTotal,
  author,
  isCurrent,
  isLast,
  label,
  tone,
  content,
  testId,
}: {
  /** 1-based relay step, drawn in the dot (never the seat number). */
  readonly step: number;
  readonly stepTotal: number;
  readonly author: string;
  /** The entry being revealed now: solid dot, primary rail segment and author. */
  readonly isCurrent: boolean;
  /** The chain's last rendered entry draws no rail below its dot. */
  readonly isLast: boolean;
  /** Optional caption at the end of the byline (画画接龙: 文字 / 画作 / 未完成). */
  readonly label?: string;
  /** `missed`: a blank entry, drawn in the warning ink. */
  readonly tone: 'normal' | 'missed';
  readonly content: ReactNode;
  readonly testId: string;
}) {
  return (
    <article
      className="gallery-relay-entry"
      data-current={isCurrent || undefined}
      data-last={isLast || undefined}
      data-tone={tone}
      data-testid={testId}
    >
      <span className="visually-hidden">{`第 ${step} / ${stepTotal} 棒，${author}`}</span>
      <span className="gallery-relay-entry-dot" aria-hidden>
        {step}
      </span>
      <div className="gallery-relay-entry-body">
        <div className="gallery-relay-entry-content">{content}</div>
        <p className="gallery-relay-entry-byline">
          <IconPersonOutline aria-hidden />
          <span className="gallery-relay-entry-author">{author}</span>
          {label !== undefined && <span className="gallery-relay-entry-label">{label}</span>}
        </p>
      </div>
    </article>
  );
}
