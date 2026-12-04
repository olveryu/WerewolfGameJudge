import './SectionHeading.css';

import type { ReactNode } from 'react';

interface SectionHeadingProps {
  /** The heading level in the page outline: `2` under a page title, `3` inside a titled card. */
  readonly level: 2 | 3;
  readonly children: ReactNode;
  /**
   * A fact about the group at the end of the heading row in caption text (`3 个玩法`); it sits
   * beside the heading, not in its accessible name.
   */
  readonly aside?: ReactNode;
}

/**
 * The one group heading (docs/DESIGN.md「层级」): the second tier of a list or card, secondary
 * size, semibold, secondary ink, no decoration. Callers place it from their own wrapper.
 */
export function SectionHeading({ level, children, aside }: SectionHeadingProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  const heading = <Heading className="section-heading">{children}</Heading>;
  if (aside === undefined) return heading;
  return (
    <div className="section-heading-row">
      {heading}
      <span className="section-heading-aside">{aside}</span>
    </div>
  );
}
