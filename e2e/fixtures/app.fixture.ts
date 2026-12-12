import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  CONTEXT_ACTION_TIMEOUT_MS,
  CONTEXT_NAVIGATION_TIMEOUT_MS,
  FIRST_LOAD_TIMEOUT_MS,
} from '../helpers/budgets';
import { installCommandFrames, takeTestObservations } from '../helpers/command-frames';
import { type DiagnosticData, setupDiagnostics } from '../helpers/diagnostics';
import { ensureAnonLogin, suppressVersionAnnouncement, waitForAppReady } from '../helpers/home';
import { takeTestEvents } from '../helpers/test-events';
import { gotoWithRetry } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';

/**
 * App fixture: ensures a single logged-in page ready on the home screen.
 *
 * Eliminates the repeated gotoWithRetry → waitForAppReady → ensureAnonLogin
 * boilerplate from every spec.
 */
interface AppFixture {
  /** Page that is logged in and on the home screen. */
  page: Page;
  /** Diagnostic data collector attached to the page. */
  diag: DiagnosticData;
}

/**
 * Multi-player fixture: N isolated browser contexts, each logged in.
 */
export interface MultiPlayerFixture {
  /** All pages (index 0 = host). */
  pages: [Page, ...Page[]];
  /** Diagnostic data per page. */
  diags: DiagnosticData[];
  /** Contexts for cleanup. */
  contexts: BrowserContext[];
}

export interface ColdRoomFixture {
  readonly page: Page;
  readonly diag: DiagnosticData;
  readonly context: BrowserContext;
}

/**
 * Contexts created via browser.newContext() do NOT inherit the playwright.config `use` block,
 * so without these defaults every action without an explicit timeout runs with timeout 0 — no
 * timeout at all. One such click once blocked a night spec for four minutes until the test-level
 * timeout killed it, with the game healthy on every page. The navigation default is pinned
 * separately so capping actions does not shorten page loads.
 */
function applyContextTimeouts(context: BrowserContext): void {
  context.setDefaultTimeout(CONTEXT_ACTION_TIMEOUT_MS);
  context.setDefaultNavigationTimeout(CONTEXT_NAVIGATION_TIMEOUT_MS);
}

/** Frames and events attached per page when a test fails or is retried. */
const REPORTED_FRAME_COUNT = 50;

export const test = base.extend<{
  app: AppFixture;
  commandFrameReport: void;
}>({
  // Every page of Playwright's own context (the built-in `page`, popups) gets its observation
  // before its first navigation.
  context: async ({ context }, use) => {
    let pageIndex = 0;
    context.on('page', (page) => {
      pageIndex += 1;
      installCommandFrames(page, `PAGE-${pageIndex}`);
    });
    await use(context);
  },
  app: async ({ page }, use) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await ensureAnonLogin(page);
    const diag = setupDiagnostics(page, 'default');
    await use({ page, diag });
  },
  commandFrameReport: [
    // Playwright requires the fixture's first argument to be an object pattern.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use, testInfo) => {
      await use();
      const observations = takeTestObservations(testInfo.testId);
      const events = takeTestEvents(testInfo.testId);
      await testInfo.attach('command-timings.json', {
        body: JSON.stringify(
          Object.fromEntries(observations.map((o) => [o.label, o.timings()])),
          null,
          2,
        ),
        contentType: 'application/json',
      });
      if (testInfo.status === testInfo.expectedStatus && testInfo.retry === 0) return;
      for (const observation of observations) {
        await testInfo.attach(`command-frames-${observation.label}.json`, {
          body: JSON.stringify(observation.recent(REPORTED_FRAME_COUNT), null, 2),
          contentType: 'application/json',
        });
      }
      await testInfo.attach('events.json', {
        body: JSON.stringify(events, null, 2),
        contentType: 'application/json',
      });
    },
    { auto: true },
  ],
});

/**
 * Create N isolated player contexts, each logged in and on the home screen.
 *
 * @param browser - Playwright Browser instance
 * @param count - Number of players (first = host)
 * @returns MultiPlayerFixture with pages, diags, contexts
 */
export async function createPlayerContexts(
  browser: Browser,
  count: number,
  options?: {
    /**
     * Runs after `newPage()` but before the page navigates to `/`, so a
     * caller can install a `routeWebSocket` gate first: the gate's
     * WebSocket override is an init script, which only runs on navigation,
     * so installing it after the page already loaded leaves the room socket
     * unrouted (the room-narration ack bypassed the gate this way).
     */
    onPageCreated?: (page: Page, index: number) => Promise<void> | void;
  },
): Promise<MultiPlayerFixture> {
  const contexts: BrowserContext[] = [];
  const pages: Page[] = [];
  const diags: DiagnosticData[] = [];

  for (let i = 0; i < count; i++) {
    const ctx = await browser.newContext();
    applyContextTimeouts(ctx);
    const page = await ctx.newPage();
    const label = i === 0 ? 'HOST' : `JOINER-${i + 1}`;
    installCommandFrames(page, label);

    await options?.onPageCreated?.(page, i);
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await ensureAnonLogin(page);

    contexts.push(ctx);
    pages.push(page);
    diags.push(setupDiagnostics(page, label));
  }

  return { pages: pages as [Page, ...Page[]], diags, contexts };
}

/** Open a room URL in a brand-new context before any Home navigation or authentication. */
export async function createColdRoomContext(
  browser: Browser,
  roomCode: string,
): Promise<ColdRoomFixture> {
  const context = await browser.newContext();
  applyContextTimeouts(context);
  const page = await context.newPage();
  installCommandFrames(page, 'COLD-DEEP-LINK');
  const diag = setupDiagnostics(page, 'COLD-DEEP-LINK');
  try {
    await suppressVersionAnnouncement(page);
    await page.goto(`/room/${roomCode}`);
    const anonymousLogin = page.getByTestId(TESTIDS.homeAnonLoginButton);
    await expect(anonymousLogin).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT_MS });
    await anonymousLogin.click();
    await waitForRoomScreenReady(page, { entry: 'other' });
    return { page, diag, context };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/**
 * A fresh, logged-out context with one page that has its command-frame observation; the caller
 * navigates and closes it.
 */
export async function createBareContext(
  browser: Browser,
  label: string,
): Promise<{ readonly context: BrowserContext; readonly page: Page }> {
  const context = await browser.newContext();
  applyContextTimeouts(context);
  const page = await context.newPage();
  installCommandFrames(page, label);
  return { context, page };
}

/**
 * Close all contexts in a MultiPlayerFixture. Safe to call in finally blocks.
 */
export async function closeAll(fixture: MultiPlayerFixture): Promise<void> {
  for (const ctx of fixture.contexts) {
    await ctx.close();
  }
}

export { expect } from '@playwright/test';
