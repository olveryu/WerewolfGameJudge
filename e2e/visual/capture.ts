import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect, test as baseAppTest } from '../fixtures/app.fixture';
import { servePlayground } from '../fixtures/playground.fixture';
import { PLAYGROUND_BUILD_MS } from '../helpers/budgets';
import { extractRoomCode, pinHomeHero } from '../helpers/home';
import { anySeatTestId } from '../helpers/ui';
import { expectAvatarShapes, expectPageArtDecoded } from './avatarShapeProbe';
import { plannedProjection, readProjection, registerOrigin } from './previewProjection';
import { isRoomScene } from './roomScene';

/**
 * Every screen fails on an uncaught page error or a refused CORS load. The gate runs on the
 * production topology (assets on a second origin, e2e-run.yml `cross-origin-assets`), where a
 * cross-origin read such as a tainted canvas throws (Sentry 7B/7Y/7E), and a CORS load that
 * meets a no-cors copy cached by an earlier load of the same asset is refused (a broken image);
 * a screenshot alone would pass while the error goes unseen. The browser reports a refused CORS
 * load only on the console (Chromium "blocked by CORS policy", WebKit "not allowed by
 * Access-Control-Allow-Origin"). A test that routes requests disables the HTTP cache
 * (Playwright `page.route`), so the cached-copy failure shows only on unrouted screens.
 */
const CORS_REFUSAL = /blocked by CORS policy|not allowed by Access-Control-Allow-Origin/;

const failOnPageError = {
  page: async ({ page }: { page: Page }, use: (page: Page) => Promise<void>) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`${error.name}: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' && CORS_REFUSAL.test(message.text())) {
        errors.push(`CORS: ${message.text()}`);
      }
    });
    await use(page);
    expect(errors, 'uncaught page errors and refused CORS loads').toEqual([]);
  },
};

/** Home draws a random picture per opening; every screenshot here sees the first one. */
const pinnedHomeHero = {
  page: async ({ page }: { page: Page }, use: (page: Page) => Promise<void>) => {
    await pinHomeHero(page);
    await use(page);
  },
};

export const test = baseAppTest
  .extend(failOnPageError)
  .extend(pinnedHomeHero)
  .extend<object, { playground: string }>({
    playground: [
      async ({ browserName: _browserName }, use) => {
        await servePlayground(async (origin) => {
          registerOrigin(origin);
          await use(origin);
        }, false);
      },
      { scope: 'worker', auto: true, timeout: PLAYGROUND_BUILD_MS },
    ],
  });

/** Opens every closed fold (`Disclosure`) inside `scope`, one summary press each. */
export async function openEveryFold(scope: Locator): Promise<void> {
  const summaries = scope.getByTestId(TESTIDS.disclosureSummary);
  const isOpen = (summary: Locator) =>
    summary.evaluate((element) => element.parentElement?.hasAttribute('open') === true);
  const count = await summaries.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const summary = summaries.nth(index);
    if (await isOpen(summary)) continue;
    await summary.click();
    await expect.poll(() => isOpen(summary)).toBe(true);
  }
  // The pointer would otherwise rest on the last summary pressed, and its hover would show or
  // not depending on where the page scrolled to.
  await scope.page().mouse.move(0, 0);
}

/**
 * Check both the real and fixed room title against navigation and the available space.
 */
async function expectRoomTitleFits(page: Page, route: string): Promise<void> {
  const title = page.getByTestId(TESTIDS.roomHeaderTitle);
  await expect(title).toBeVisible();
  const roomCode = await extractRoomCode(page);
  await expect(title).toHaveText(`房间 ${roomCode}`);
  expect(route).toBe(`/room/${roomCode}`);
  await title.evaluate(async (element) => {
    await element.ownerDocument.fonts.ready;
  });
  await expectNoInlineOverflow(title);
  await expect(title).toBeInViewport({ ratio: 1 });
}

/** Check the two printed characters and arrow, including the board beneath open sheets. */
async function expectBookmarkFits(page: Page) {
  const title = page.getByTestId(TESTIDS.roomGameSummaryTitle);
  if (!(await title.isVisible())) return;
  const bookmark = await title.evaluate((element) => {
    const button = element.querySelector('button');
    if (!button) return null;
    const arrow = button.querySelector('svg');
    if (!arrow) throw new Error('Missing bookmark arrow');
    const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
    const glyphs = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (arrow.contains(node)) continue;
      const range = document.createRange();
      for (let i = 0; i < (node.textContent?.length ?? 0); i++) {
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        glyphs.push(range.getBoundingClientRect());
      }
    }
    const [first, second] = glyphs;
    if (glyphs.length !== 2 || !first || !second) throw new Error('Expected two bookmark glyphs');
    return {
      advance: second.top - first.top,
      font: parseFloat(getComputedStyle(button.firstElementChild ?? button).fontSize),
      arrowOffset: arrow.getBoundingClientRect().top - second.top,
      left: button.getBoundingClientRect().left,
    };
  });
  if (!bookmark) return;
  expect(bookmark.advance).toBeGreaterThanOrEqual(bookmark.font);
  expect(bookmark.arrowOffset).toBeGreaterThanOrEqual(bookmark.font);
  const tally = page.getByTestId(TESTIDS.sheriffElectionHud).getByTestId(TESTIDS.actionMessage);
  if (await tally.isVisible()) {
    const right = await tally.evaluate((element) => element.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(bookmark.left);
  }
}

/** Check both directions after capture without changing the next checkpoint's state. */
export async function expectBookmarkToggle(page: Page, expanded: boolean) {
  const toggle = page.getByTestId(TESTIDS.roomGameSummaryToggle);
  await expect(toggle).toHaveAttribute('aria-expanded', String(expanded));
  for (const next of [!expanded, expanded]) {
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(next));
    await expectBookmarkFits(page);
  }
}

/** The first ballot has two candidates and ten eligible voters. */
export async function expectFirstBallotHeading(page: Page) {
  const hud = page.getByTestId(TESTIDS.sheriffElectionHud);
  await expect(hud.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveText(
    /白天\s*·\s*警长竞选\s*首轮投票中/,
  );
  const tally = hud.getByTestId(TESTIDS.actionMessage);
  await expect(tally).toBeVisible();
  await expect(tally).toHaveText(/已投\s*0\s*\/\s*10\s*票/);
  await expect(page.getByTestId(TESTIDS.roomGameSummaryToggle)).toBeVisible();
  await expectBookmarkFits(page);
}

/** Waits until every drawing on the page has decoded its image. */
export async function expectDrawingsDecoded(page: Page): Promise<void> {
  for (const image of await page.getByTestId(TESTIDS.pictionaryDrawingImage).all()) {
    await expect
      .poll(() =>
        image.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
  }
}

/** Stabilises what varies run to run on app pages: the fallback avatar's tint, toasts (see the file). */
const APP_PAGE_SCREENSHOT_STYLE = path.join(__dirname, 'app-page-screenshot.css');

/** Hides live room titles and per-run settings email under open sheets. */
const HIDE_RANDOM_TEXT_STYLE = path.join(__dirname, 'hide-random-text.css');

/**
 * Lets every running, finite document-timeline animation on the page reach its end (a sheet's
 * entrance and snap) before a capture that disables animations, which would otherwise jump a
 * running one to its end in the capture itself. A cancelled animation (its element unmounted or
 * its animation replaced) has ended too. Infinite animations (spinners, name styles) and paused
 * ones never finish, so they are left to the capture's own handling. Only the animations running
 * when it is called are awaited. WebKit's image quality after a move is pinned by
 * app-page-screenshot.css, not by waiting.
 */
export async function settleFiniteAnimations(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const running = document
      .getAnimations()
      .filter(
        (animation) =>
          animation.timeline === document.timeline &&
          animation.playState === 'running' &&
          Number.isFinite(animation.effect?.getComputedTiming().endTime),
      );
    await Promise.allSettled(running.map((animation) => animation.finished));
  });
}

/**
 * Captures an app page, after the avatar render probe has measured every avatar on it
 * (`avatars`: the page must show at least one, so the probe cannot pass by measuring nothing).
 * `scrollDriven`: the page shows state driven by a scroll timeline (the reveal's skill-box fade
 * and 「下滑看全部」). Playwright's default `animations: 'disabled'` finishes only animations with
 * a finite end time and cancels the rest; a scroll-driven animation ends at a percentage, not a
 * finite time, so it is cancelled and the state it drives disappears from the capture. Such a
 * page is captured with animations allowed, once its entrance has settled. The room's scroll
 * edges work this way: their shadows (pinnedEndRow.css, scrollEdge.css).
 * `mask`: more regions drawn from random data on this page only.
 * `frozen`: the test has paused the page's animations at a chosen moment itself
 * (`freezeRevealEntrance`); finishing them would jump past that moment, so they are left as they
 * are.
 * `randomText`: how the per-run settings email stays out of the comparison. `mask`
 * (default) paints over them; `hide` draws them transparent, for a page with a sheet open, which a
 * mask, painted above everything, would cover where the value sits behind the sheet.
 */
export async function expectPage(
  page: Page,
  name: string,
  {
    avatars = false,
    scrollDriven = false,
    frozen = false,
    randomText = 'mask',
    extent = 'page',
    mask = [],
  }: {
    avatars?: boolean;
    scrollDriven?: boolean;
    frozen?: boolean;
    randomText?: 'mask' | 'hide';
    /** 'viewport' for a modal sheet: the page behind it is inert, its length says nothing. */
    extent?: 'page' | 'viewport';
    mask?: readonly Locator[];
  } = {},
): Promise<void> {
  await expectAvatarShapes(page, avatars);
  await expectPageArtDecoded(page, avatars);
  // Settling waits for time-based animations only, so it holds under a scroll timeline too.
  if (!frozen) {
    await settleFiniteAnimations(page);
  }
  const room = await readProjection(page);
  const hasHeader = await page.getByTestId(TESTIDS.roomHeader).isVisible();
  if (hasHeader) {
    await expectRoomTitleFits(page, room?.route ?? new URL(page.url()).pathname);
    await expectBookmarkFits(page);
  }
  // Direct Playground entries have a verified projection but no production fixture registration.
  const fixedRoom = room !== null || isRoomScene(page);
  const hideRandomText = !fixedRoom && (hasHeader || randomText === 'hide');
  const viewport = page.viewportSize();
  if (room && viewport) {
    const planned = plannedProjection(page);
    const capture = {
      provider: 'preview',
      recipeVersion: 1,
      checkpoint: name,
      targetSeat: null,
      project: test.info().project.name,
      textPercent: 100,
    };
    if (planned) {
      test.info().annotations.push({
        type: 'visual-intent',
        description: JSON.stringify({ ...capture, ...planned }),
      });
    }
    test.info().annotations.push({
      type: 'visual-checkpoint',
      description: JSON.stringify({
        group: room.group,
        scene: room.scene,
        actor: room.actor,
        seat: room.seat,
        ...viewport,
        ...capture,
        recipe: room.recipe,
      }),
    });
  }
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: extent === 'page',
    mask: [...(randomText === 'mask' ? [page.getByTestId(TESTIDS.settingsEmail)] : []), ...mask],
    stylePath: hideRandomText
      ? [APP_PAGE_SCREENSHOT_STYLE, HIDE_RANDOM_TEXT_STYLE]
      : APP_PAGE_SCREENSHOT_STYLE,
    animations: scrollDriven || frozen ? 'allow' : 'disabled',
  });
}

/**
 * Asserts the edge fades of a sideways scroller (inlineScroller.css) follow its scroll position:
 * at the start only the end fades, at the end only the start fades. The capture cannot show
 * them, as `animations: 'disabled'` cancels scroll-driven animations (see `expectPage`), so this
 * reads the fade widths the scroll timeline animates. The page runs the production build, so a
 * minifier that collapses the timeline (an `animation` shorthand turned into a `0s` duration)
 * fails here. Leaves the scroller at its start.
 */
export async function expectInlineScrollerFades(scroller: Locator): Promise<void> {
  const fades = () =>
    scroller.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        start: style.getPropertyValue('--inline-scroller-fade-start').trim(),
        end: style.getPropertyValue('--inline-scroller-fade-end').trim(),
      };
    });
  const { overflows, fade } = await scroller.evaluate((element) => ({
    overflows: element.scrollWidth > element.clientWidth,
    fade: getComputedStyle(element).getPropertyValue('--size-scroll-fade').trim(),
  }));
  expect(overflows, 'the scroller must overflow at 390px for its fades to show').toBe(true);
  const scrollTo = (end: boolean) =>
    scroller.evaluate((element, toEnd) => {
      element.scrollLeft = toEnd ? element.scrollWidth : 0;
    }, end);
  await scrollTo(false);
  await expect.poll(fades).toEqual({ start: '0px', end: fade });
  await scrollTo(true);
  await expect.poll(fades).toEqual({ start: fade, end: '0px' });
  await scrollTo(false);
  await expect.poll(fades).toEqual({ start: '0px', end: fade });
}

/** Asserts an element shows all its content without scrolling sideways. */
export async function expectNoInlineOverflow(element: Locator): Promise<void> {
  const overflow = await element.evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow, 'the element must show all its content without scrolling sideways').toBe(0);
}

/**
 * The opener's click leaves the pointer where the sheet rises: whether a key under it shows its
 * hover then depends on when the browser re-hit-tests the moved layout (gallery-overlay-picker
 * shot the 平民 chip lifted in one run and resting in the next). Park the pointer on the backdrop's
 * top-left corner, which no surface covers, before the shot.
 */
export async function movePointerOffSheet(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

/**
 * Holds the pressed look (press.css) on every press key `keys` selects, until the page closes:
 * each key is held in `:active` through DevTools (`CSS.forcePseudoState`), and motion is allowed
 * for the rest of the test (the sink shows only without `prefers-reduced-motion: reduce`) unless
 * `reducedMotion` asks for `reduce`.
 * DevTools takes a CSS selector, not a Playwright locator: build it from test ids
 * (`pressKeysIn`, `pressKeysOf`). Chromium only (DevTools).
 */
export async function holdPressed(
  page: Page,
  keys: string,
  { reducedMotion = 'no-preference' }: { readonly reducedMotion?: 'reduce' | 'no-preference' } = {},
): Promise<void> {
  await page.emulateMedia({ reducedMotion });
  const session = await page.context().newCDPSession(page);
  await session.send('DOM.enable');
  await session.send('CSS.enable');
  const { root } = await session.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await session.send('DOM.querySelectorAll', {
    nodeId: root.nodeId,
    selector: keys,
  });
  if (nodeIds.length === 0) throw new Error(`[FAIL-FAST] No press key matches ${keys}`);
  for (const nodeId of nodeIds) {
    await session.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active'] });
  }
}

/**
 * Pressed text stays readable on its pressed fill (WCAG AA, axe's `color-contrast` rule). Only
 * the held keys are checked: what is not pressed keeps main's rest colours. `restGaps` leaves out
 * content inside the keys that already misses AA at rest on main, which the press does not
 * change (reported in the pull request, not fixed by it). axe paces its checks with timers: a
 * page whose clock is paused (a timed room scene) must resume it first.
 */
export async function expectHeldKeysReadable(
  page: Page,
  keys: string,
  restGaps: string | null = null,
): Promise<void> {
  const builder = new AxeBuilder({ page }).include(keys).withRules(['color-contrast']);
  if (restGaps !== null) builder.exclude(restGaps);
  const contrast = await builder.analyze();
  expect(contrast.violations).toEqual([]);
}

/** Every press key inside the element with test id `scopeTestId`. */
export function pressKeysIn(scopeTestId: string): string {
  return `[data-testid="${scopeTestId}"] [data-press]`;
}

/**
 * Every press key of a TESTIDS family, whatever its key: the ids `family` makes share the prefix
 * left of their key, read from the id of `sampleKey` (any key).
 */
export function pressKeysOf<K extends string | number>(
  family: (key: K) => string,
  sampleKey: K,
): string {
  const sample = family(sampleKey);
  const suffix = String(sampleKey);
  if (suffix.length === 0 || !sample.endsWith(suffix)) {
    throw new Error(`[FAIL-FAST] Test id ${sample} does not end with its key ${suffix}`);
  }
  return `[data-press][data-testid^="${sample.slice(0, -suffix.length)}"]`;
}

/** Holds `keys` pressed, captures the page as `name` (`expectPage`) and checks the held keys. */
export async function expectPagePressed(
  page: Page,
  name: string,
  keys: string,
  options: { readonly avatars?: boolean } = {},
): Promise<void> {
  await holdPressed(page, keys);
  await expectPage(page, name, options);
  await expectHeldKeysReadable(page, keys);
}

/** Whether a fold's summary (`Disclosure`) stands open: its parent details carries the state. */
export function isFoldOpen(summary: Locator): Promise<boolean> {
  return summary.evaluate((element) => element.parentElement?.hasAttribute('open') === true);
}

/** Shows `:focus-visible` on `target`: focused, then left and re-entered from the keyboard. */
export async function focusFromKeyboard(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}

/** Parks the pointer off the card, so the key under the last tap shows no hover. */
export async function parkPointer(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

/**
 * Every whole term on the page (WholeTermsText: a 「quoted」 name, a seat's 「N号」) sits on one
 * line: no 「号」 starts a line on its own.
 */
export async function expectWholeTermsUnbroken(page: Page) {
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll('.whole-term')]
      .filter((term) => term.getClientRects().length > 1)
      .map((term) => term.textContent),
  );
  expect(broken, 'terms broken across lines').toEqual([]);
}

/** Wait for consecutive equal layout samples, not for a desired assertion to become true. */
export async function stableGeometry<T>(page: Page, measure: () => Promise<T>): Promise<T> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<number>((resolve) => requestAnimationFrame(resolve));
  });
  let sample = await measure();
  await expect
    .poll(
      async () => {
        await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(resolve)));
        const previous = sample;
        sample = await measure();
        return JSON.stringify(previous) === JSON.stringify(sample);
      },
      { message: 'geometry settles across rendered frames' },
    )
    .toBe(true);
  return sample;
}

/** Tile bounds and actual press targets from the same rendered frame, in seat order. */
export async function seatTileBoxes(page: Page) {
  const tiles = page.getByTestId(TESTIDS.roomSeatGrid).getByTestId(anySeatTestId(TESTIDS.seatTile));
  return stableGeometry(page, () =>
    tiles.evaluateAll((elements) =>
      elements.map((element) => {
        const { x, y, right, bottom } = element.getBoundingClientRect();
        const button = element.querySelector('button');
        if (!button) throw new Error('Missing seat button');
        const { width, height } = button.getBoundingClientRect();
        return { x, y, right, bottom, width, height };
      }),
    ),
  );
}

/** A drawing keeps its 4:3 at every window size (features/drawing/components/drawingFit). */
export async function expectDrawingAtFourThree(canvas: Locator) {
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('[FAIL-FAST] the drawing canvas is not laid out');
  // A pixel of rounding either way on each side.
  expect(Math.abs(box.width * 3 - box.height * 4)).toBeLessThanOrEqual(7);
}
