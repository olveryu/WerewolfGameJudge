import './SectionHeading.css';

import type { ReactNode } from 'react';

interface SectionHeadingProps {
  /**
   * The heading level in the page outline: `2` under a page title, `3` inside a titled card, `4` a
   * sub-group inside a group (a stats panel's own sections), drawn one step down at caption size.
   */
  readonly level: 2 | 3 | 4;
  readonly children: ReactNode;
  /**
   * A fact about the group at the end of the heading row in caption text (`3 个玩法`); it sits
   * beside the heading, not in its accessible name.
   */
  readonly aside?: ReactNode;
}

const HEADING_ELEMENT = { 2: 'h2', 3: 'h3', 4: 'h4' } as const satisfies Record<
  SectionHeadingProps['level'],
  'h2' | 'h3' | 'h4'
>;

/**
 * The one group heading (docs/DESIGN.md「层级」): the second tier of a list or card, secondary
 * size, semibold, secondary ink, no decoration. Callers place it from their own wrapper.
 */
export function SectionHeading({ level, children, aside }: SectionHeadingProps) {
  const Heading = HEADING_ELEMENT[level];
  const heading = (
    <Heading className="section-heading" data-level={level}>
      {children}
    </Heading>
  );
  if (aside === undefined) return heading;
  return (
    <div className="section-heading-row">
      {heading}
      <span className="section-heading-aside">{aside}</span>
    </div>
  );
}
