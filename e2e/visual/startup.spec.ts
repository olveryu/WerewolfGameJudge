import path from 'node:path';

import { type Page } from '@playwright/test';

import { expect, test as baseAppTest } from '../fixtures/app.fixture';
import { gotoWithRetry } from '../helpers/ui';
import { test } from './capture';

/** Pins the boot splash progress sheen, which `animations: 'disabled'` cannot reach (see the file). */
const BOOT_SPLASH_SCREENSHOT_STYLE = path.join(__dirname, 'boot-splash-screenshot.css');

/** The app entry the splash downloads, in the dev server and in the build. */
const APP_ENTRY = /\/(?:src\/main\.tsx|assets\/index-[^/]+\.js)(?:\?.*)?$/;

/** Start-up stops on the environment-ready milestone: the entry only reports it. */
const ENVIRONMENT_READY_ENTRY = `window.dispatchEvent(new CustomEvent('boot-progress', { detail: 'environment-ready' }));`;

/**
 * Answers the splash's request for the app entry with `status` and `body`. The splash reads the
 * entry with a CORS fetch and then runs it as a module script, so a cross-origin asset base needs
 * CORS on the stub too. Returns whether the entry was requested.
 */
async function stubAppEntry(
  page: Page,
  answer: { readonly status: number; readonly body: string },
): Promise<() => boolean> {
  let intercepted = false;
  await page.route(APP_ENTRY, (route) => {
    intercepted = true;
    const origin = route.request().headers()['origin'];
    return route.fulfill({
      status: answer.status,
      contentType: 'text/javascript',
      headers:
        origin === undefined
          ? {}
          : { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' },
      body: answer.body,
    });
  });
  return () => intercepted;
}

async function expectStartupSplash(page: Page): Promise<void> {
  const intercepted = await stubAppEntry(page, { status: 200, body: ENVIRONMENT_READY_ENTRY });
  await gotoWithRetry(page, '/');
  expect(intercepted()).toBe(true);
  // The splash is index.html's static markup, before React and its test ids: read it by id.
  await page.waitForFunction(() => document.getElementById('boot-percent')?.textContent === '95%');
}

/**
 * The entry answers 503: the splash fails fast (bootSplash.ts loadApp rejects, an uncaught page
 * error by design) and shows the failure hint over the large refresh key.
 */
async function expectFailedSplash(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const intercepted = await stubAppEntry(page, { status: 503, body: '' });
  await gotoWithRetry(page, '/');
  expect(intercepted()).toBe(true);
  await page.waitForFunction(
    () => document.getElementById('boot-splash')?.dataset.phase === 'failed',
  );
  expect(await page.evaluate(() => document.getElementById('boot-refresh')?.dataset.variant)).toBe(
    'stage-primary',
  );
  // WebKit reports the message with the error's name in front.
  await expect
    .poll(() => errors)
    .toEqual([expect.stringMatching(/^(?:Error: )?Boot splash could not load the app$/)]);
}

test.describe('Visual — startup progress', () => {
  test('shows the environment-ready milestone before the app replaces the splash', async ({
    page,
  }) => {
    await expectStartupSplash(page);
    await expect(page).toHaveScreenshot('boot-splash-startup.png', {
      fullPage: true,
      stylePath: BOOT_SPLASH_SCREENSHOT_STYLE,
    });
  });
});

// Not `test`: its fixture fails on any page error, and this failure path throws one by design.
baseAppTest.describe('Visual — startup failure', () => {
  baseAppTest(
    'shows the failure hint and the refresh key in place of the bar',
    async ({ page }) => {
      await expectFailedSplash(page);
      await expect(page).toHaveScreenshot('boot-splash-failed.png', { fullPage: true });
    },
  );
});

/**
 * Screens the layout (not a pixel constant) must keep the title clear of the progress bar and of
 * the failure hint on: small phones, the WeChat web view's visible areas under its navigation bar
 * (393×756, 430×752, 375×603), short landscape windows where the title is taller than the room
 * above the foot, and OS text scale 125% (a 20px root), where the title block grows.
 */
const TITLE_FOOT_SCREENS = [
  [320, 568, 20],
  [360, 640, 20],
  [390, 844, 20],
  [393, 756, 16],
  [393, 756, 20],
  [430, 752, 20],
  [375, 603, 20],
  [568, 320, 20],
  [844, 300, 20],
  [700, 260, 20],
  [640, 220, 16],
  [640, 220, 20],
] as const;

baseAppTest.describe('Visual — boot splash, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  // The project runs with full motion for the identity reveal's ink; the splash's motion is not
  // under test here. Its mist is blurred and blended and drifts forever: WebKit composites it while
  // it runs, and the capture cancels the animation and repaints it in the page, racing the
  // compositor, so a capture lands on one of several renderings of the mist a level or two apart.
  // Under reduced motion the mist does not drift and every capture is the same.
  baseAppTest.use({ reducedMotion: 'reduce' });

  baseAppTest("startup milestone with the title on the art's foot", async ({ page }) => {
    await expectStartupSplash(page);
    await expect(page).toHaveScreenshot('boot-splash-webkit-iphone-startup.png', {
      fullPage: true,
      stylePath: BOOT_SPLASH_SCREENSHOT_STYLE,
    });
  });

  baseAppTest('failure hint and refresh key', async ({ page }) => {
    await expectFailedSplash(page);
    await expect(page).toHaveScreenshot('boot-splash-webkit-iphone-failed.png', { fullPage: true });
  });

  for (const [width, height, rootPx] of TITLE_FOOT_SCREENS) {
    baseAppTest(
      `title stays clear of the foot at a ${rootPx}px root, ${width}x${height}`,
      ({ page }) => expectTitleClearOfFoot(page, width, height, rootPx),
    );
  }
});

// Chromium lays the title and the hints out too: the same screens, in the same flow.
baseAppTest.describe('Visual — boot splash title and foot', () => {
  for (const [width, height, rootPx] of TITLE_FOOT_SCREENS) {
    baseAppTest(
      `title stays clear of the foot at a ${rootPx}px root, ${width}x${height}`,
      ({ page }) => expectTitleClearOfFoot(page, width, height, rootPx),
    );
  }
});

async function expectTitleClearOfFoot(
  page: Page,
  width: number,
  height: number,
  rootPx: number,
): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.addInitScript((fontSize) => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = fontSize;
    });
  }, `${rootPx}px`);
  // The startup stub stops on the entering phase (「进入首页」).
  await expectStartupSplash(page);
  const startup = await readSplashFoot(page, '.boot-load');
  await page.unrouteAll();
  await expectFailedSplash(page);
  const failed = await readSplashFoot(page, '#boot-hint');
  await expectHintWithinFoot(page);
  // Offline takes the hint over with the longest one.
  await page.context().setOffline(true);
  await page.waitForFunction(
    () => document.getElementById('boot-hint')?.textContent === '当前无网络连接，请检查网络后刷新',
  );
  const offline = await readSplashFoot(page, '#boot-hint');
  await expectHintWithinFoot(page);
  for (const foot of [startup, failed, offline]) {
    expect(foot.firstTop - foot.subtitleBottom).toBeGreaterThanOrEqual(MIN_TITLE_FOOT_GAP_PX);
  }
  // The failure swaps the foot in the same grid cell: the title does not move.
  expect(failed.subtitleBottom).toBe(startup.subtitleBottom);
  expect(offline.subtitleBottom).toBe(startup.subtitleBottom);
}

/**
 * The hint's text stays inside the screen less the foot's side padding, and when it takes two lines
 * it breaks between its phrases (after a comma), never inside one. The bounds come from the layout,
 * which is the screen (`inset: 0`), not from the foot: text that cannot break widens the foot's grid
 * track and the foot with it, so the foot's own box would move with the overflow.
 */
async function expectHintWithinFoot(page: Page): Promise<void> {
  const hint = await page.evaluate(() => {
    const element = document.getElementById('boot-hint');
    const layout = document.querySelector('.boot-splash-layout');
    const bottom = document.querySelector('.boot-splash-bottom');
    if (element === null || layout === null || bottom === null) {
      throw new Error('Boot splash is missing its hint');
    }
    const text = document.createRange();
    text.selectNodeContents(element);
    const lines: string[] = [];
    let lineTop: number | null = null;
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const data = node.textContent ?? '';
      for (let index = 0; index < data.length; index += 1) {
        const glyph = document.createRange();
        glyph.setStart(node, index);
        glyph.setEnd(node, index + 1);
        const top = Math.round(glyph.getBoundingClientRect().top);
        if (top !== lineTop) {
          lines.push('');
          lineTop = top;
        }
        lines[lines.length - 1] = `${lines.at(-1) ?? ''}${data.charAt(index)}`;
      }
    }
    const textBox = text.getBoundingClientRect();
    const screen = layout.getBoundingClientRect();
    const padding = getComputedStyle(bottom);
    return {
      textLeft: textBox.left,
      textRight: textBox.right,
      startBound: screen.left + Number.parseFloat(padding.paddingInlineStart),
      endBound: screen.right - Number.parseFloat(padding.paddingInlineEnd),
      lines,
    };
  });
  expect(hint.textLeft).toBeGreaterThanOrEqual(hint.startBound);
  expect(hint.textRight).toBeLessThanOrEqual(hint.endBound);
  for (const line of hint.lines.slice(0, -1)) expect(line).toMatch(/，$/);
}

/** The sample's 26px title-to-foot gap at a 16px root, minus slack for rounding. */
const MIN_TITLE_FOOT_GAP_PX = 24;

async function readSplashFoot(
  page: Page,
  firstSelector: '.boot-load' | '#boot-hint',
): Promise<{
  readonly subtitleBottom: number;
  readonly firstTop: number;
}> {
  return page.evaluate(async (selector) => {
    // Compare the same font metrics across the two navigations, not a transient fallback.
    await document.fonts.ready;
    const subtitle = document.querySelector('.night-art-subtitle');
    const first = document.querySelector(selector);
    if (subtitle === null || first === null) throw new Error(`Boot splash is missing ${selector}`);
    // The subtitle's text, not its box: text that spills out of a box too short for it is still
    // drawn, and it is the text that must stay clear of the foot.
    const text = document.createRange();
    text.selectNodeContents(subtitle);
    const box = first.getBoundingClientRect();
    return {
      subtitleBottom: Math.round(text.getBoundingClientRect().bottom),
      firstTop: Math.round(box.top),
    };
  }, firstSelector);
}
