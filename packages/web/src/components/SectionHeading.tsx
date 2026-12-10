import './SectionHeading.css';

import type { ReactNode } from 'react';

interface SectionHeadingProps {
  /**
   * The heading level in the page outline: `2` under a page title, `3` inside a titled card, `4` a
   * sub-group inside a group (a stats panel's own sections), drawn one step down at caption size.
   */
  readonly level: 2 | 3 | 4;
  readonly children: ReactNode;
  /** The heading's id, for a region that takes its name from it (`aria-labelledby`). */
  readonly id?: string;
}

const HEADING_ELEMENT = { 2: 'h2', 3: 'h3', 4: 'h4' } as const satisfies Record<
  SectionHeadingProps['level'],
  'h2' | 'h3' | 'h4'
>;

/**
 * The one group heading (docs/DESIGN.md「层级」): the second tier of a list or card, secondary
 * size, semibold, secondary ink, no decoration. Callers place it from their own wrapper.
 */
export function SectionHeading({ level, children, id }: SectionHeadingProps) {
  const Heading = HEADING_ELEMENT[level];
  return (
    <Heading id={id} className="section-heading" data-level={level}>
      {children}
    </Heading>
  );
}
