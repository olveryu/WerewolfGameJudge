/** The task heading at the top of a room stage's task (shared by every relay-style game). */

import './RoomTaskHeading.css';

import type { ReactNode } from 'react';

import { PlacedHeading } from '@/components/SectionHeading';
import { TESTIDS } from '@/testids';

/**
 * A stage's task heading: a stage icon, the step title, an optional one-line description, and
 * optionally the screen's lead text (`content`, e.g. the sentence to draw). With `content` the
 * title becomes the instruction under the lead text. A byline credits a supplied source.
 *
 * The title is a placed heading: the stage's first heading (h2), and a level down when the caller
 * places the stage under a titled surface.
 */
export function RoomTaskHeading({
  icon,
  title,
  source,
  description,
  descriptionId,
  content,
  titleId,
  artwork = false,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly source?: string;
  readonly description?: string;
  readonly descriptionId?: string;
  readonly content?: ReactNode;
  /** Id of the title, so an input can take it as its name with `aria-labelledby`. */
  readonly titleId?: string;
  /** Place the instruction against the picture, with its source at the trailing edge. */
  readonly artwork?: boolean;
}) {
  return (
    <div
      className="room-task-heading"
      data-artwork={artwork || undefined}
      data-has-content={content === undefined ? undefined : true}
      data-testid={TESTIDS.roomTaskHeading}
    >
      <span className="room-task-heading-icon" aria-hidden>
        {icon}
      </span>
      <div className="room-task-heading-copy">
        {source !== undefined && <span className="room-task-heading-source">{source}</span>}
        {content !== undefined && (
          <div className="room-task-heading-content" data-testid={TESTIDS.roomTaskHeadingContent}>
            {content}
          </div>
        )}
        <PlacedHeading
          id={titleId}
          className="room-task-heading-title"
          data-testid={TESTIDS.roomTaskHeadingTitle}
        >
          {title}
        </PlacedHeading>
        {description !== undefined && (
          <p id={descriptionId} className="room-task-heading-description">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}
