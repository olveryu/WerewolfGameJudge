import type { ByRoleMatcher, ByRoleOptions } from '@testing-library/react';

/** Any bound queries (`screen`, `within(…)`, a render result) that can find by role. */
interface Queries {
  getByRole(role: ByRoleMatcher, options?: ByRoleOptions): HTMLElement;
}

/**
 * The `<section>` a heading opens. Sections are unnamed (a named section is a `region` landmark,
 * a last resort), so the heading is how a reader, and a test, finds one.
 */
export function sectionByHeading(
  queries: Queries,
  heading: Pick<ByRoleOptions, 'level' | 'name'>,
): HTMLElement {
  const section = queries.getByRole('heading', heading).closest('section');
  if (!(section instanceof HTMLElement)) {
    throw new Error(`the heading ${String(heading.name)} opens no section`);
  }
  return section;
}
