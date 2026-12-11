/** AppToaster toasts, located by test id only. */

import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';

/** Waits for a toast titled `title` and, when given, carrying `message` under it. */
export async function expectToast(page: Page, title: string, message?: string): Promise<void> {
  const toast = page.getByTestId(TESTIDS.toast).filter({ hasText: title });
  await expect(toast).toBeVisible();
  if (message !== undefined) await expect(toast).toContainText(message);
}
