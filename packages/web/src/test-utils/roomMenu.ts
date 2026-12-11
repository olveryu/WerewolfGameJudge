import type { BoundFunctions, queries } from '@testing-library/react';

import { sectionByHeading } from '@/test-utils/sectionByHeading';

type Queries = BoundFunctions<typeof queries>;

/** One of the room menu's sections, by the h2 that opens it (a titled danger group's too). */
export function roomMenuSection(menu: Queries, title: string): HTMLElement {
  return sectionByHeading(menu, { level: 2, name: title });
}

/** The room menu's danger section around the key named `keyName` (drawn apart by its class). */
export function roomMenuDangerSection(menu: Queries, keyName: string): HTMLElement {
  const section = menu.getByRole('button', { name: keyName }).closest('.room-menu-danger');
  if (!(section instanceof HTMLElement)) {
    throw new Error(`the room menu key「${keyName}」is not in the danger section`);
  }
  return section;
}
