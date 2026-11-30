/** AppToaster toasts, located by test id only. */

import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';

const TOAST_TIMEOUT_MS = 5000;

/** Waits for a toast titled `title` and, when given, carrying `message` under it. */
export async function expectToast(page: Page, title: string, message?: string): Promise<void> {
  const toast = page.getByTestId(TESTIDS.toast).filter({ hasText: title });
  await expect(toast).toBeVisible({ timeout: TOAST_TIMEOUT_MS });
  if (message !== undefined) await expect(toast).toContainText(message);
}
