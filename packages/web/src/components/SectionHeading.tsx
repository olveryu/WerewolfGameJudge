import './SectionHeading.css';

import { createContext, type ReactNode, use } from 'react';

type SectionHeadingLevel = 2 | 3 | 4;

/**
 * The level the next group heading takes. A page's own title is its h1 (`ScreenHeader`), and so is
 * a dialog's or a sheet's (`AppDialog.Title`, `AppDrawer.Title`), so a page's groups and a
 * surface's groups open at 2; a surface with no visible title (named by `aria-label`) opens at 2
 * as well. A part that draws its own h2 title inside a page or a surface (a panel subpage, a
 * settings card) moves its content to 3 with `HeadingsUnderTitle`; a group nested under a group
 * heading moves one further with `NestedHeadings`. Placement decides the level, so a part reused
 * under different titles (the stats sections: a settings card, a profile sheet's game section)
 * never skips one.
 */
const HeadingLevelContext = createContext<SectionHeadingLevel>(2);

const HEADING_ELEMENT = { 2: 'h2', 3: 'h3', 4: 'h4' } as const satisfies Record<
  SectionHeadingLevel,
  'h2' | 'h3' | 'h4'
>;

/**
 * Content of a dialog or sheet (`AppDialog.Content`, `AppDrawer.Content` place it): under its h1
 * title, or with no visible title (named by `aria-label`), its group headings are h2, whatever the
 * level where the surface was opened from (a portal keeps the React context of its opener).
 */
export function HeadingsInSurface({ children }: { readonly children: ReactNode }) {
  return <HeadingLevelContext value={2}>{children}</HeadingLevelContext>;
}

/** Content under a part's own visible h2 title (a panel subpage, a settings card): h3. */
export function HeadingsUnderTitle({ children }: { readonly children: ReactNode }) {
  return <HeadingLevelContext value={3}>{children}</HeadingLevelContext>;
}

/** Content under a group heading: its own group headings are one level down. */
export function NestedHeadings({ children }: { readonly children: ReactNode }) {
  const level = use(HeadingLevelContext);
  if (level === 4) {
    throw new Error(
      '[FAIL-FAST] NestedHeadings under an h4: group headings stop at h4 (docs/DESIGN.md「层级」); flatten the groups',
    );
  }
  return <HeadingLevelContext value={level === 2 ? 3 : 4}>{children}</HeadingLevelContext>;
}

/**
 * A group heading at the level of where it is placed, drawn with its caller's own face (a record's
 * section title) instead of `SectionHeading`'s.
 */
export function PlacedHeading({
  id,
  className,
  children,
  'data-tone': tone,
  'data-testid': testId,
}: {
  /** Lets a field elsewhere take this heading as its name (`aria-labelledby`). */
  readonly id?: string;
  readonly className?: string;
  readonly children: ReactNode;
  /** A variant of the caller's face (its stylesheet's `[data-tone]`). */
  readonly 'data-tone'?: string;
  readonly 'data-testid'?: string;
}) {
  const Heading = HEADING_ELEMENT[use(HeadingLevelContext)];
  return (
    <Heading id={id} className={className} data-tone={tone} data-testid={testId}>
      {children}
    </Heading>
  );
}

interface SectionHeadingProps {
  /**
   * How it looks, independent of its level: `group` is the second tier of a list or card;
   * `subgroup` a sub-group inside a group, drawn one step down at caption size.
   */
  readonly tier: 'group' | 'subgroup';
  readonly children: ReactNode;
}

/**
 * The one group heading (docs/DESIGN.md「层级」): secondary size, semibold, secondary ink, no
 * decoration. Its level comes from where it is placed (`HeadingsUnderTitle`, `NestedHeadings`);
 * callers place it from their own wrapper.
 */
export function SectionHeading({ tier, children }: SectionHeadingProps) {
  const Heading = HEADING_ELEMENT[use(HeadingLevelContext)];
  return (
    <Heading className="section-heading" data-tier={tier}>
      {children}
    </Heading>
  );
}
