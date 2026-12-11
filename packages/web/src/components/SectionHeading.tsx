import './SectionHeading.css';

import type { ReactNode } from 'react';

interface SectionHeadingProps {
  /**
   * The heading level in the outline, the next after the heading it sits under: `2` under a page
   * or titled dialog's own title, or first in a sheet without a visible title (named by
   * `aria-label`); one more inside each nested group. Levels are never skipped.
   */
  readonly level: 2 | 3 | 4;
  /**
   * How it looks, independent of its level: `group` is the second tier of a list or card;
   * `subgroup` a sub-group inside a group, drawn one step down at caption size.
   */
  readonly tier: 'group' | 'subgroup';
  readonly children: ReactNode;
}

const HEADING_ELEMENT = { 2: 'h2', 3: 'h3', 4: 'h4' } as const satisfies Record<
  SectionHeadingProps['level'],
  'h2' | 'h3' | 'h4'
>;

/**
 * The one group heading (docs/DESIGN.md「层级」): secondary size, semibold, secondary ink, no
 * decoration. Callers place it from their own wrapper.
 */
export function SectionHeading({ level, tier, children }: SectionHeadingProps) {
  const Heading = HEADING_ELEMENT[level];
  return (
    <Heading className="section-heading" data-tier={tier}>
      {children}
    </Heading>
  );
}
