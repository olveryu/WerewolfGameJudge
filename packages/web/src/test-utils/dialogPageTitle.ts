/**
 * A screen that is both a page and a dialog's content (docs/DESIGN.md「Page changes」): in its
 * dialog form it renders no ScreenHeader, so it has no page title and takes no page focus. A
 * page-focus request left by the page change that opened the dialog's host stays unclaimed.
 */
import { screen } from '@testing-library/react';
import { expect } from 'vitest';

import { claimMountedPageTitle, requestPageFocus } from '@/features/navigation/pageFocus';

/** Leaves a pending page-focus request, as a page change to a page with a title does. */
export function requestHostPageFocus(): void {
  requestPageFocus('dialog-host', true);
}

/**
 * After the dialog form rendered (`ready`: something only that form shows): no page title, and the
 * commit-time claim moves focus to no title. Clears the pending request afterwards.
 */
export async function expectNoPageTitleIn(ready: () => Promise<HTMLElement>): Promise<void> {
  await ready();
  expect(document.querySelector('.screen-header-title')).toBeNull();
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  const focusedBefore = document.activeElement;
  claimMountedPageTitle();
  expect(document.activeElement).toBe(focusedBefore);
  requestPageFocus('dialog-host-left', false);
}
