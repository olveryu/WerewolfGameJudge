import { expect, type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { FIRST_LOAD_TIMEOUT_MS, RECONNECT_TIMEOUT_MS } from './budgets';

/** The not-live banner; absent while the link is live (even with pending durable commands). */
export function linkStatusBanner(page: Page): Locator {
  return page.getByTestId(TESTIDS.connectionStatusContainer);
}

/**
 * Whether a page's room link is not live. Pages that are not on the room screen
 * have no banner and read as connected.
 */
export async function isDisconnected(page: Page): Promise<boolean> {
  return linkStatusBanner(page).isVisible();
}

/** Wait until the not-live banner is gone; fails when the link does not recover in time. */
export async function waitForLinkLive(page: Page): Promise<void> {
  await expect(linkStatusBanner(page)).toBeHidden({ timeout: RECONNECT_TIMEOUT_MS });
}

/**
 * Ensure all pages are connected. If any page shows the not-live banner, wait
 * for its link to recover before returning.
 *
 * Designed to be called inside poll loops (pollUntil, waitForRoleTurn, etc.)
 * with near-zero overhead when all pages are connected (~1ms per page).
 */
export async function ensureConnected(pages: Page[]): Promise<void> {
  const disconnected: Page[] = [];
  for (const page of pages) {
    if (await isDisconnected(page)) disconnected.push(page);
  }
  if (disconnected.length === 0) return;
  await Promise.all(disconnected.map((page) => waitForLinkLive(page)));
}

interface WaitForRoomScreenReadyOptions {
  /**
   * How the page reached the room: `created` right after creating it, when the share dialog
   * opens on its own; `other` for every other entry (join, deep link, reload, return).
   */
  readonly entry: 'created' | 'other';
}

/**
 * Wait for the room screen to be ready: header shown, the share dialog that opens on its own
 * after creation closed, and the link live (every page, host included: an action pressed while
 * the link is down queues instead of reaching the server).
 */
export async function waitForRoomScreenReady(
  page: Page,
  opts: WaitForRoomScreenReadyOptions,
): Promise<void> {
  await expect(page.getByTestId(TESTIDS.roomHeader)).toBeVisible({
    timeout: FIRST_LOAD_TIMEOUT_MS,
  });
  await waitForPageChange(page);

  if (opts.entry === 'created') {
    const qrModal = page.getByTestId(TESTIDS.qrCodeModal);
    // useAutoShowRoomShareQr opens it exactly when the host arrives with entryReason 'created'.
    await expect(qrModal).toBeVisible();
    const close = qrModal.getByTestId(TESTIDS.qrCodeCloseButton);
    await expect(close).toHaveAccessibleName('关闭分享房间');
    await close.click();
    await expect(qrModal).toBeHidden();
  }

  await waitForLinkLive(page);
}

/**
 * Wait until a page push has finished: during the push (docs/DESIGN.md「Page changes」) the
 * view-transition overlay takes every tap, so Playwright would retry the next click and scroll the
 * page looking for a clear point.
 */
export async function waitForPageChange(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(() => {
        // The route can mount before the browser creates its transition animations.
        if (document.activeViewTransition) return true;
        return document
          .getAnimations()
          .some((animation) =>
            animation.effect instanceof KeyframeEffect
              ? (animation.effect.pseudoElement ?? '').startsWith('::view-transition')
              : false,
          );
      }),
    )
    .toBe(false);
}
