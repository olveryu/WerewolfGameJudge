import { randomUUID } from 'node:crypto';
import path from 'node:path';

import AxeBuilder from '@axe-core/playwright';
import type { Browser, Locator, Page, Route } from '@playwright/test';

import {
  TemplateCategory,
  type WerewolfPublicStats,
} from '../../packages/game-engine/src/games/werewolf/public';
import { REWARD_POOL } from '../../packages/game-engine/src/product/rewards/catalog';
import { ADMIN_PASSWORD_KEY } from '../../packages/web/src/config/storageKeys';
import {
  DELETED_ROOM_CODE,
  DIAGNOSED_CREATED_AT,
  DIAGNOSED_ROOM_CODE,
  DIAGNOSTICS_LOOKBACK_MS,
  diagnosticsPage,
} from '../../packages/web/src/mocks/adminMock/roomDiagnostics';
import {
  createMockRoomPlayers,
  createMockRooms,
} from '../../packages/web/src/mocks/adminMock/rooms';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { UNDERCOVER_TEST_WORD_PAIR } from '../../packages/web/src/test-utils/undercoverState';
import { TESTIDS } from '../../packages/web/src/testids';
import { IDENTITY_REVEAL_TIMELINE } from '../../packages/web/src/theme/motion';
import { createPlayerContexts, expect, test as baseAppTest } from '../fixtures/app.fixture';
import { FIRST_LOAD_TIMEOUT_MS, FULL_MOTION_REVEAL_UNLOCK_TIMEOUT_MS } from '../helpers/budgets';
import {
  enterRoomCodeViaNumPad,
  expectPinnedHomeHero,
  extractRoomCode,
  openJoinRoomDialog,
  pinHomeHero,
  selectGameMode,
  startRoomCreation,
  submitJoinRoom,
  suppressVersionAnnouncement,
  waitForAppReady,
} from '../helpers/home';
import { pressPromptButton } from '../helpers/prompts';
import { anySeatTestId, gotoWithRetry } from '../helpers/ui';
import { waitForPageChange, waitForRoomScreenReady } from '../helpers/waits';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { DecryptoRoomPage } from '../pages/DecryptoRoomPage';
import { FibRoomPage } from '../pages/FibRoomPage';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import { expectAvatarShapes, expectPageArtDecoded } from './avatarShapeProbe';
import {
  avalonAssassinFixture,
  avalonEndedFixture,
  avalonNominationFixture,
  avalonQuestFixture,
  avalonRejectedProposalFixture,
  avalonViewingFixture,
  avalonVoteFixture,
  decryptoDecodeFixture,
  decryptoEncryptFixture,
  decryptoEndedFixture,
  decryptoGuessFixture,
  decryptoInterceptFixture,
  decryptoRoundResultFixture,
  decryptoRoundResultPlayerFixture,
  decryptoRoundTwoFixture,
  decryptoSharedEndedFixture,
  decryptoSpectatorFixture,
  decryptoTakeoverFixture,
  decryptoTiebreakFixture,
  decryptoTiebreakJudgeFixture,
  decryptoWaitingFixture,
  type DrawbluffScreen,
  drawbluffScreenFixture,
  DRAWGUESS_EIGHT_LONG_WRONG_GUESSES,
  DRAWGUESS_LONG_WRONG_GUESSES,
  DRAWGUESS_MAX_NAME,
  drawGuessAnsweringFixture,
  drawGuessEndedFixture,
  drawGuessRoundEndFixture,
  fibkingEndedFixture,
  fibkingSpectatorEndedFixture,
  fibkingViewingFixture,
  pictionaryGuessStepFixture,
  pictionaryScreenFixture,
  type RoomFixture,
  secrethitlerExecutiveFixture,
  secrethitlerLegislativeFixture,
  secrethitlerPolicyPeekFixture,
  secrethitlerViewingFixture,
  secrethitlerVotingFixture,
  serveRoomFixture,
  spotmatchEndedFixture,
  spotmatchPlayingFixture,
  storyRelayScreenFixture,
  storyRelaySecondStepFixture,
  toolboxIdentityActiveFixture,
  undercoverViewingFixture,
  werewolfAvengerViewingFixture,
  werewolfEndedFixture,
  werewolfMaskedManEndedFixture,
  werewolfMaskedManSheriffDayFixture,
  werewolfNominationFixture,
  werewolfSeerChoosingFixture,
  werewolfSeerResultFixture,
  werewolfSheriffEndedFixture,
  werewolfSheriffVoteFixture,
  werewolfTreasureMasterFixture,
  werewolfTwelveSeatNightFixture,
  werewolfWitchFixture,
} from './room-fixtures';

/**
 * Visual gate (UI drift lock P2).
 *
 * The shared-component gallery block by block, then the key pages at 390×844,
 * compared pixel for pixel with `e2e/visual/__screenshots__/`. Run only through
 * `scripts/e2e-visual.mjs`, which pins the rendering environment; a visible
 * change updates its baselines in the same pull request
 * (`pnpm run e2e:visual:update`).
 *
 * Anything drawn from random data is stabilised: the wolf-paw fallback avatar's
 * tint (seeded by the random anonymous user id, which room fixtures also bind to
 * the host seat) is pinned and toasts are hidden by the screenshot stylesheet;
 * the random room title is checked then drawn transparent, and the settings
 * email is masked or transparent. Every avatar is otherwise compared as drawn. Screens whose
 * content is random in a real game (dealt roles, words, draws) are drawn from
 * fixed fixtures instead: the gacha result on its bench page, room screens from
 * engine-built states served over the room socket (`room-fixtures.ts`). Data
 * released by time (werewolf camp statistics, shown two hours after a game
 * ends) is answered with a fixed HTTP response.
 */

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
const test = baseAppTest.extend(failOnPageError).extend(pinnedHomeHero);
const appTest = baseAppTest.extend(failOnPageError).extend(pinnedHomeHero);

const GALLERY_BLOCKS = [
  'screen-header',
  'button',
  'interaction',
  'icon-button',
  'switch',
  'choice-card',
  'badge',
  'chip',
  'option-row',
  'density',
  'tabs',
  'stepper',
  'seat-dot',
  'avatar',
  'progress',
  'num-pad',
  'text-field',
  'select',
  'check-radio',
  'disclosure',
  'overlay',
  'team-tones',
] as const;

/** Opens every closed fold (`Disclosure`) inside `scope`, one summary press each. */
async function openEveryFold(scope: Locator): Promise<void> {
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
 * Even fixture rooms rebind to the server's random code. Its brush digits vary in width, so a
 * mask would itself move between captures. Check the real title before making its ink transparent.
 */
async function expectRoomTitleFits(page: Page): Promise<void> {
  if (!(await page.getByTestId(TESTIDS.roomHeader).isVisible())) return;
  const title = page.getByTestId(TESTIDS.roomHeaderTitle);
  await expect(title).toBeVisible();
  const roomCode = await extractRoomCode(page);
  await expect(title).toHaveText(`房间 ${roomCode}`);
  expect(new URL(page.url()).pathname).toBe(`/room/${roomCode}`);
  await title.evaluate(async (element) => {
    await element.ownerDocument.fonts.ready;
  });
  await expectNoInlineOverflow(title);
  await expect(title).toBeInViewport({ ratio: 1 });
}

/** The one fixed image served for every game's protected drawing media in these fixtures. */
const DRAWING_FIXTURE = path.join(__dirname, '../fixtures/pictionary-drawing.png');

/**
 * Answers a drawing game's protected drawing media with the fixed image (the fixtures' drawings
 * have no object in storage), or, with `failed`, with a server error.
 */
async function serveDrawings(
  page: Page,
  game: 'pictionary' | 'drawbluff' | 'drawguess',
  { failed = false } = {},
): Promise<void> {
  // Answered here without reaching the worker: the fixture room has no stored drawing, and a
  // round trip would leave the request open long enough for a page lifecycle abort to drop it.
  await page.route(`**/api/games/${game}/rooms/*/media/*`, (route) =>
    route.fulfill(
      failed
        ? { status: 500, body: '' }
        : { status: 200, contentType: 'image/png', path: DRAWING_FIXTURE },
    ),
  );
}

/** Waits until every drawing on the page has decoded its image. */
async function expectDrawingsDecoded(page: Page): Promise<void> {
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

/** Draws the per-run settings email transparent under an open sheet. */
const HIDE_RANDOM_TEXT_STYLE = path.join(__dirname, 'hide-random-text.css');

/** Pins the boot splash progress sheen, which `animations: 'disabled'` cannot reach (see the file). */
const BOOT_SPLASH_SCREENSHOT_STYLE = path.join(__dirname, 'boot-splash-screenshot.css');

/**
 * Lets every running, finite document-timeline animation on the page reach its end (a sheet's
 * entrance and snap) before a capture that disables animations, which would otherwise jump a
 * running one to its end in the capture itself. A cancelled animation (its element unmounted or
 * its animation replaced) has ended too. Infinite animations (spinners, name styles) and paused
 * ones never finish, so they are left to the capture's own handling. Only the animations running
 * when it is called are awaited. WebKit's image quality after a move is pinned by
 * app-page-screenshot.css, not by waiting.
 */
async function settleFiniteAnimations(page: Page): Promise<void> {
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
async function expectPage(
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
  await expectRoomTitleFits(page);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    fullPage: extent === 'page',
    mask: [...(randomText === 'mask' ? [page.getByTestId(TESTIDS.settingsEmail)] : []), ...mask],
    stylePath:
      randomText === 'mask'
        ? APP_PAGE_SCREENSHOT_STYLE
        : [APP_PAGE_SCREENSHOT_STYLE, HIDE_RANDOM_TEXT_STYLE],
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
async function expectInlineScrollerFades(scroller: Locator): Promise<void> {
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

/**
 * Every game box on the page stands on its shelf: its picture loaded, inside its slot and centred
 * across it (a box alone on a shelf of two or three columns stands at its share of the shelf,
 * GameCabinet.css), its foot on the board's top edge. An entry box's picture fills its box
 * (`object-fit: contain`, standing at its foot), so its element's box is checked.
 */
async function expectGameBoxesStandOnShelves(page: Page): Promise<void> {
  await waitForPageChange(page);
  // Resizing can select a new srcset candidate even when the previous bitmap was decoded.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.querySelectorAll<HTMLImageElement>('img.game-box-art')].map((image) =>
        image.decode(),
      ),
    );
  });
  const problems = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('img.game-box-art')].flatMap((img) => {
      const slot = img.closest('.game-cabinet-slot');
      if (slot === null) throw new Error('a game box outside a cabinet slot');
      const name = img.closest('[aria-label]')?.getAttribute('aria-label') ?? img.currentSrc;
      const style = getComputedStyle(slot);
      const outer = slot.getBoundingClientRect();
      const left = outer.left + Number.parseFloat(style.paddingLeft);
      const right = outer.right - Number.parseFloat(style.paddingRight);
      const entry = img.closest('.game-box[data-size="entry"]');
      const label = entry?.querySelector('.game-cabinet-label');
      if (entry && !label) throw new Error(`${name}: missing shelf label`);
      const foot = label
        ? label.getBoundingClientRect().top
        : outer.bottom - Number.parseFloat(style.paddingBottom);
      const rect = img.getBoundingClientRect();
      const found: string[] = [];
      if (label) {
        const button = img.closest('button');
        const bounds = label.getBoundingClientRect();
        const x = bounds.left + bounds.width / 2;
        const y = bounds.top + bounds.height / 2;
        if (
          !button ||
          !button.contains(label) ||
          bounds.height === 0 ||
          bounds.bottom > outer.bottom + 0.5 ||
          (y >= 0 && y < innerHeight && !button.contains(document.elementFromPoint(x, y)))
        ) {
          found.push(`${name}: label outside its pressable shelf`);
        }
      }
      if (rect.width === 0 || rect.height === 0) found.push(`${name}: empty art`);
      if (!img.complete || img.naturalWidth === 0) found.push(`${name}: not loaded`);
      if (rect.left < left - 0.5 || rect.right > right + 0.5) {
        found.push(`${name}: ${rect.left}–${rect.right} outside ${left}–${right}`);
      }
      if (Math.abs((rect.left + rect.right) / 2 - (left + right) / 2) > 0.5) {
        found.push(`${name}: not centred in its slot`);
      }
      if (Math.abs(rect.bottom - foot) > 0.5) {
        found.push(`${name}: foot at ${rect.bottom}, board at ${foot}`);
      }
      return found;
    }),
  );
  expect(problems).toEqual([]);
}

/**
 * Sets the reader's text size, as a browser's or the OS's text scaling does: the root font size,
 * which every rem follows (an entry shelf's count; not the boxes, whose names are in their
 * pictures, nor the shelves' columns, which follow the width alone).
 */
async function setRootTextScale(page: Page, percent: number): Promise<void> {
  await page.evaluate((scale) => {
    document.documentElement.style.fontSize = `${scale}%`;
  }, percent);
}

/** How many boxes stand on a tier page's last shelf's first row at the current width. */
async function shelfColumns(page: Page, tier: 'main' | 'mini'): Promise<number> {
  return page.getByTestId(TESTIDS.gamePickerTierPage(tier)).evaluate((tierPage) => {
    const rows = tierPage.querySelectorAll('.game-cabinet-row');
    const row = rows[rows.length - 1];
    if (row === undefined) throw new Error('the tier page holds no shelf');
    // Boxes on one row stand on one board; their pictures differ in height, so the foot decides.
    const feet = [...row.querySelectorAll('.game-box')].map(
      (box) => box.getBoundingClientRect().bottom,
    );
    const first = feet[0];
    if (first === undefined) throw new Error('the shelf holds no box');
    return feet.filter((foot) => Math.abs(foot - first) < 1).length;
  });
}

/**
 * The main shelf's first box (the tier's headline, a hero box) is the largest box on the page: no
 * half box outgrows it in width or in area, however many stand to a row (a lone half box stands at
 * its share of the shelf, centred: GameCabinet.css).
 */
async function expectHeroOutranksHalves(page: Page): Promise<void> {
  const boxes = await page.getByTestId(TESTIDS.gamePickerTierPage('main')).evaluate((tierPage) =>
    [...tierPage.querySelectorAll('.game-box')].map((box) => {
      const art = box.querySelector('img.game-box-art');
      if (art === null) throw new Error('a game box has no picture');
      const rect = art.getBoundingClientRect();
      return {
        size: box.getAttribute('data-size'),
        width: rect.width,
        area: rect.width * rect.height,
      };
    }),
  );
  const [hero, ...halves] = boxes;
  if (hero === undefined) throw new Error('the main shelf holds no box');
  expect(hero.size, 'the main shelf opens with its hero box').toBe('hero');
  expect(halves.length, 'the main shelf holds half boxes').toBeGreaterThan(0);
  for (const half of halves) {
    expect(half.size).toBe('half');
    expect(half.width, 'a half box against the hero').toBeLessThan(hero.width);
    expect(half.area, 'a half box against the hero').toBeLessThan(hero.area);
  }
}

/**
 * `box` scrolled to the top of the document (the alignment Playwright's click retries use) stops
 * below the sticky screen header and stays hittable; the scroll lands where it asks, short of the
 * page's end, so the check rests on the header's scroll padding and not on a page too short to
 * scroll.
 */
async function expectScrolledBoxClearsHeader(page: Page, box: Locator): Promise<void> {
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await box.evaluate((element) => element.scrollIntoView({ block: 'start', behavior: 'instant' }));
  const scroll = await page.evaluate(() => ({
    y: window.scrollY,
    max: document.documentElement.scrollHeight - window.innerHeight,
  }));
  expect(scroll.y).toBeGreaterThan(0);
  expect(scroll.y).toBeLessThan(scroll.max);
  // The box's top edge, a pixel in (a scroll offset lands on a whole pixel and a box's top need
  // not), is the box's own and not the sticky header's: a header over the box would take the tap.
  const hitsTopEdge = await box.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + 1);
    return hit !== null && element.contains(hit);
  });
  expect(hitsTopEdge, 'the box takes a tap at its top edge, clear of the header').toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/**
 * Every box picture declares its laid-out width in `sizes` (GAME_BOX_SIZES, gamePicker.ts), written
 * from the page's and the cabinet's CSS: the picture is that wide, so the browser picks the
 * candidate the box needs.
 */
async function expectGameBoxSizesMatchLayout(page: Page): Promise<void> {
  const mismatches = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLImageElement>('img.game-box-art')].flatMap((img) => {
      // The size `sizes` resolves to, as the browser reads it: the first entry whose media
      // condition matches (the last has none), laid out as a width.
      const chosen = img.sizes
        .split(/,(?![^(]*\))/)
        .map((candidate) => candidate.trim())
        .find((candidate) => {
          const match = /^(\([^)]*\))\s+(.+)$/.exec(candidate);
          return match === null || window.matchMedia(match[1] ?? '').matches;
        });
      if (chosen === undefined) throw new Error(`no size of ${img.sizes} applies`);
      const holder = document.createElement('div');
      holder.style.width = chosen.replace(/^\([^)]*\)\s+/, '');
      document.body.append(holder);
      const declared = holder.getBoundingClientRect().width;
      holder.remove();
      const laidOut = img.getBoundingClientRect().width;
      return Math.abs(declared - laidOut) <= 1
        ? []
        : [`${img.currentSrc}: sizes ${declared}, laid out ${laidOut}`];
    }),
  );
  expect(mismatches).toEqual([]);
}

/** Identities added to the default set: more than a phone row of tabs would hold. */
const TOOLBOX_IDENTITIES_ADDED = 8;

/**
 * Identities added to the default one to reach the most a toolbox allows (30,
 * `TOOLBOX_IDENTITY_LIMITS.maxIdentityTypes`, game-engine toolbox state/types.ts).
 */
const TOOLBOX_IDENTITY_MAX_ADDED = 29;

/** A name of the toolbox's longest length (`TOOLBOX_IDENTITY_LIMITS.nameMaxLength`, 20). */
const LONGEST_TOOLBOX_IDENTITY_NAME = '午夜钟楼下独自守夜的白发老守墓人和他的猫';

/** Asserts an element shows all its content without scrolling sideways. */
async function expectNoInlineOverflow(element: Locator): Promise<void> {
  const overflow = await element.evaluate((node) => node.scrollWidth - node.clientWidth);
  expect(overflow, 'the element must show all its content without scrolling sideways').toBe(0);
}

/**
 * The `visual-390` project runs with `reducedMotion: 'reduce'`. Asserts that nothing under
 * `target` moves: no transition of a spatial property with a duration, and no running animation
 * whose keyframes touch anything but opacity (colour and fade feedback stay, docs/DESIGN.md
 * 「动效」).
 */
async function expectNoSpatialMotion(target: Locator): Promise<void> {
  const moving = await target.evaluate((root) => {
    const spatial = /^(all|transform|translate|scale|rotate|inset|top|right|bottom|left)$/;
    const keyframeKeys = new Set(['offset', 'computedOffset', 'easing', 'composite', 'opacity']);
    const found: string[] = [];
    for (const element of [root, ...root.querySelectorAll('*')]) {
      const name = element.getAttribute('class') ?? element.tagName;
      const style = getComputedStyle(element);
      const properties = style.transitionProperty.split(',').map((value) => value.trim());
      const durations = style.transitionDuration.split(',').map((value) => parseFloat(value));
      properties.forEach((property, index) => {
        if (spatial.test(property) && (durations[index % durations.length] ?? 0) > 0) {
          found.push(`${name}: transition ${property}`);
        }
      });
      for (const animation of element.getAnimations()) {
        if (!(animation.effect instanceof KeyframeEffect)) continue;
        for (const keyframe of animation.effect.getKeyframes()) {
          for (const key of Object.keys(keyframe)) {
            if (!keyframeKeys.has(key)) found.push(`${name}: animation ${key}`);
          }
        }
      }
    }
    return found;
  });
  expect(moving).toEqual([]);
}

/**
 * The opener's click leaves the pointer where the sheet rises: whether a key under it shows its
 * hover then depends on when the browser re-hit-tests the moved layout (gallery-overlay-picker
 * shot the 平民 chip lifted in one run and resting in the next). Park the pointer on the backdrop's
 * top-left corner, which no surface covers, before the shot.
 */
async function movePointerOffSheet(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

test.describe('Reduced motion — nothing moves', () => {
  test('a sheet and a dialog fade in place', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
    for (const overlay of ['picker', 'decision'] as const) {
      await page.getByTestId(TESTIDS.uiGalleryTarget(`overlay-${overlay}`)).click();
      const surface = page.getByTestId(TESTIDS.uiGalleryOverlay(overlay));
      await expect(surface).toBeVisible();
      await expectNoSpatialMotion(surface);
      await page.keyboard.press('Escape');
      await expect(surface).toBeHidden();
    }
  });

  // Reduced motion keeps the pressed colour and drops the sink (press.css): a held key stays where
  // it rests. Every press block of the gallery, held under `reduce`.
  test('a held key keeps its place', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
    const keys = PRESSED_GALLERY_BLOCKS.map((block) =>
      pressKeysIn(TESTIDS.uiGalleryBlock(block)),
    ).join(', ');
    const offsets = () =>
      page.evaluate(
        (selector) =>
          Array.from(document.querySelectorAll(selector), (key) => {
            const face = key.getAttribute('data-press') === 'face' ? key.firstElementChild : key;
            if (face === null) throw new Error('[FAIL-FAST] A face key has no face');
            return getComputedStyle(face).translate;
          }),
        keys,
      );
    const resting = await offsets();
    await holdPressed(page, keys, { reducedMotion: 'reduce' });
    expect(await offsets()).toEqual(resting);
  });
});

// Forced colours: the keys' unavailable faces (global.css draws them in GrayText, unfaded) and a
// selected key's press and focus rings (press.css, global.css).
test.describe('Visual — UI gallery, forced colours', () => {
  test.use({ forcedColors: 'active' });

  test.beforeEach(async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
  });

  for (const block of ['button', 'icon-button', 'chip'] as const) {
    test(`gallery block ${block}`, async ({ page }) => {
      await expect(page.getByTestId(TESTIDS.uiGalleryBlock(block))).toHaveScreenshot(
        `gallery-forced-colors-${block}.png`,
      );
    });
  }

  // A selected key focused: one ring outside on the page in the page's ink (CanvasText). Held: the
  // press ring is drawn inside the Highlight fill in its own ink (HighlightText). Both: the focus
  // ring outside doubles. Each state reads apart (press.css, global.css).
  test('selected chip focused', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('chip'));
    await page.mouse.move(0, 0);
    await block.getByTestId(TESTIDS.uiGalleryTarget('chip-selected')).focus();
    await expect(block).toHaveScreenshot('gallery-forced-colors-chip-selected-focus.png');
  });

  // A tab in a sideways-scrolling list draws its focus ring inside its edge, where the list does
  // not clip it. Held, the press ring sits one ring further in; focused and held, the doubled ring
  // stays inside too: three different rings.
  test('scrolling tab focused', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('tabs'));
    await page.mouse.move(0, 0);
    await block.getByTestId(TESTIDS.uiGalleryTarget('tab-scroll-unselected')).focus();
    await expect(block).toHaveScreenshot('gallery-forced-colors-tab-scroll-focus.png');
  });

  test('scrolling tab pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('tabs'));
    await block.getByTestId(TESTIDS.uiGalleryTarget('tab-scroll-unselected')).hover();
    await page.mouse.down();
    await expect(block).toHaveScreenshot('gallery-forced-colors-tab-scroll-pressed.png');
    await page.mouse.up();
  });

  test('scrolling tab focused and pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('tabs'));
    await page.mouse.move(0, 0);
    await block.getByTestId(TESTIDS.uiGalleryTarget('tab-scroll-unselected')).focus();
    await page.keyboard.down('Space');
    await expect(block).toHaveScreenshot('gallery-forced-colors-tab-scroll-focus-pressed.png');
    await page.keyboard.up('Space');
  });

  // A selected tab draws its press ring inside its fill in the fill's ink; focused and held, both
  // lines of the doubled ring lie on the fill too, so the two read apart.
  test('selected scrolling tab pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('tabs'));
    await block.getByTestId(TESTIDS.uiGalleryTarget('tab-scroll-selected')).hover();
    await page.mouse.down();
    await expect(block).toHaveScreenshot('gallery-forced-colors-tab-scroll-selected-pressed.png');
    await page.mouse.up();
  });

  test('selected scrolling tab focused and pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('tabs'));
    await page.mouse.move(0, 0);
    await block.getByTestId(TESTIDS.uiGalleryTarget('tab-scroll-selected')).focus();
    await page.keyboard.down('Space');
    await expect(block).toHaveScreenshot(
      'gallery-forced-colors-tab-scroll-selected-focus-pressed.png',
    );
    await page.keyboard.up('Space');
  });

  test('selected chip pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('chip'));
    await block.getByTestId(TESTIDS.uiGalleryTarget('chip-selected')).hover();
    await page.mouse.down();
    await expect(block).toHaveScreenshot('gallery-forced-colors-chip-selected-pressed.png');
    await page.mouse.up();
  });

  test('selected chip focused and pressed', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('chip'));
    await page.mouse.move(0, 0);
    await block.getByTestId(TESTIDS.uiGalleryTarget('chip-selected')).focus();
    await page.keyboard.down('Space');
    await expect(block).toHaveScreenshot('gallery-forced-colors-chip-selected-focus-pressed.png');
    await page.keyboard.up('Space');
  });
});

test.describe('Visual — UI gallery', () => {
  test.beforeEach(async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
  });

  // The muted badge now clears AA too; no gallery target is exempt.
  test('gallery at rest adds no contrast gap or label mismatch', async ({ page }) => {
    const { violations } = await new AxeBuilder({ page })
      .include(`[data-testid="${TESTIDS.uiGalleryRoot}"]`)
      .withRules(['color-contrast', 'label-content-name-mismatch'])
      .analyze();
    const nodes = violations.flatMap((violation) =>
      violation.nodes.map((node) => ({ target: node.target.join(' '), why: node.failureSummary })),
    );
    expect(
      nodes.map(({ target }) => target).sort(),
      `Contrast or label violations at rest: ${JSON.stringify(nodes, null, 1)}`,
    ).toEqual([...GALLERY_REST_CONTRAST_GAPS].sort());
  });

  for (const block of GALLERY_BLOCKS) {
    test(`gallery block ${block}`, async ({ page }) => {
      if (block === 'avatar') {
        await expectAvatarShapes(page, true);
        await expectPageArtDecoded(page, true);
      }
      // The production build keeps a sideways tab row's fades (a minifier must not collapse them).
      if (block === 'tabs') {
        await expectInlineScrollerFades(page.getByTestId(TESTIDS.uiGalleryScrollTabs));
      }
      await expect(page.getByTestId(TESTIDS.uiGalleryBlock(block))).toHaveScreenshot(
        `gallery-${block}.png`,
      );
    });
  }

  // Overlay classes (docs/DESIGN.md「浮层」): each opens over the gallery; the page is the shot.
  for (const overlay of [
    'decision',
    'decision-icon',
    'picker',
    'info',
    'info-tall',
    'panel',
  ] as const) {
    test(`gallery overlay ${overlay}`, async ({ page }) => {
      await page.getByTestId(TESTIDS.uiGalleryTarget(`overlay-${overlay}`)).click();
      await expect(page.getByTestId(TESTIDS.uiGalleryOverlay(overlay))).toBeVisible();
      await movePointerOffSheet(page);
      await expect(page).toHaveScreenshot(`gallery-overlay-${overlay}.png`);
    });
  }

  // A drop-down owns its sheet (not the gallery's overlay state): the cover rows, the 2nd picked.
  test('gallery select open', async ({ page }) => {
    const trigger = page.getByTestId(TESTIDS.uiGallerySelectMedia);
    const sheet = await openSelectSheet(trigger);
    expect(await selectRowsOf(trigger, sheet)).toHaveLength(3);
    await expectPageArtDecoded(page, false);
    await movePointerOffSheet(page);
    await expect(page).toHaveScreenshot('gallery-select-open.png');
  });

  // Every fold of the disclosure block opened (the block shot above is the closed state).
  test('gallery block disclosure, opened', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('disclosure'));
    await openEveryFold(block);
    await expect(block).toHaveScreenshot('gallery-disclosure-open.png');
  });

  // A field flush with an opened fold's edge keeps its whole focus ring (the fold clips only
  // its height while it animates).
  test('gallery block disclosure, a field focused inside an opened fold', async ({ page }) => {
    const block = page.getByTestId(TESTIDS.uiGalleryBlock('disclosure'));
    await openEveryFold(block);
    const field = page.getByTestId(TESTIDS.uiGalleryTarget('disclosure-field'));
    // focus-visible comes only from the keyboard: focus the field, step back, then Tab onto it.
    await field.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(field).toBeFocused();
    await expect(block).toHaveScreenshot('gallery-disclosure-focus.png');
  });

  for (const target of ['button-primary', 'button-secondary', 'icon-button'] as const) {
    test(`gallery ${target} hover and keyboard focus`, async ({ page }) => {
      const block = page.getByTestId(TESTIDS.uiGalleryBlock('interaction'));
      const control = page.getByTestId(TESTIDS.uiGalleryTarget(target));
      await control.hover();
      await expect(block).toHaveScreenshot(`gallery-${target}-hover.png`);
      await page.mouse.move(0, 0);
      // focus-visible comes only from the keyboard: focus the control before it, then Tab.
      await control.focus();
      await page.keyboard.press('Shift+Tab');
      await page.keyboard.press('Tab');
      await expect(control).toBeFocused();
      await expect(block).toHaveScreenshot(`gallery-${target}-focus.png`);
    });
  }
});

const GALLERY_REST_CONTRAST_GAPS: readonly string[] = [];

/** Gallery blocks whose keys take the press look (press.css): one pressed shot each. */
const PRESSED_GALLERY_BLOCKS = [
  'button',
  'icon-button',
  'choice-card',
  'badge',
  'chip',
  'option-row',
  'tabs',
  'stepper',
  'num-pad',
  'select',
  'disclosure',
  'team-tones',
] as const;

/**
 * Holds the pressed look (press.css) on every press key `keys` selects, until the page closes:
 * each key is held in `:active` through DevTools (`CSS.forcePseudoState`), and motion is allowed
 * for the rest of the test (the sink shows only without `prefers-reduced-motion: reduce`) unless
 * `reducedMotion` asks for `reduce`.
 * DevTools takes a CSS selector, not a Playwright locator: build it from test ids
 * (`pressKeysIn`, `pressKeysOf`). Chromium only (DevTools).
 */
async function holdPressed(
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
 * page whose clock is paused (`pauseFixtureClock`) must resume it first.
 */
async function expectHeldKeysReadable(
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
function pressKeysIn(scopeTestId: string): string {
  return `[data-testid="${scopeTestId}"] [data-press]`;
}

/**
 * Every press key of a TESTIDS family, whatever its key: the ids `family` makes share the prefix
 * left of their key, read from the id of `sampleKey` (any key).
 */
function pressKeysOf<K extends string | number>(family: (key: K) => string, sampleKey: K): string {
  const sample = family(sampleKey);
  const suffix = String(sampleKey);
  if (suffix.length === 0 || !sample.endsWith(suffix)) {
    throw new Error(`[FAIL-FAST] Test id ${sample} does not end with its key ${suffix}`);
  }
  return `[data-press][data-testid^="${sample.slice(0, -suffix.length)}"]`;
}

/** Holds `keys` pressed, captures the page as `name` (`expectPage`) and checks the held keys. */
async function expectPagePressed(
  page: Page,
  name: string,
  keys: string,
  options: { readonly avatars?: boolean } = {},
): Promise<void> {
  await holdPressed(page, keys);
  await expectPage(page, name, options);
  await expectHeldKeysReadable(page, keys);
}

// The pressed look of every key family (docs/DESIGN.md「按下」).
test.describe('Visual — UI gallery pressed', () => {
  test.beforeEach(async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
  });

  for (const block of PRESSED_GALLERY_BLOCKS) {
    test(`gallery block ${block} pressed`, async ({ page }) => {
      const keys = pressKeysIn(TESTIDS.uiGalleryBlock(block));
      await holdPressed(page, keys);
      await expect(page.getByTestId(TESTIDS.uiGalleryBlock(block))).toHaveScreenshot(
        `gallery-${block}-pressed.png`,
      );
      await expectHeldKeysReadable(page, keys);
    });
  }
});

test.describe('Visual — UI gallery, wide window', () => {
  // From 600px a sheet leaves the bottom edge and sits centred (AppDialog.css).
  test.use({ viewport: { width: 1024, height: 768 } });

  test('gallery overlay info at 1024px', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/ui');
    await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
    await page.getByTestId(TESTIDS.uiGalleryTarget('overlay-info')).click();
    await expect(page.getByTestId(TESTIDS.uiGalleryOverlay('info'))).toBeVisible();
    await movePointerOffSheet(page);
    await expect(page).toHaveScreenshot('gallery-overlay-info-1024.png');
  });
});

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

test.describe('Visual — signed-out entry', () => {
  test('home and login dialog', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await expectPinnedHomeHero(page);
    await expectPage(page, 'home-signed-out');
    await page.getByTestId(TESTIDS.homeEnterRoomButton).click();
    await expect(page.getByTestId(TESTIDS.loginDialog)).toHaveAccessibleName('登录');
    await expectPage(page, 'login-dialog', { avatars: true });
  });

  // The pin wraps `Storage.prototype.getItem`; every screen here runs under it, so it must
  // answer each storage from that storage (the router's scroll restoration reads sessionStorage).
  test('home picture pin leaves storage reads unchanged', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await expectPinnedHomeHero(page);
    const reads = await page.evaluate(() => {
      const key = 'e2e-pin-probe';
      window.localStorage.setItem(key, 'local');
      window.sessionStorage.setItem(key, 'session');
      return {
        local: window.localStorage.getItem(key),
        session: window.sessionStorage.getItem(key),
      };
    });
    expect(reads).toEqual({ local: 'local', session: 'session' });
  });

  // The pack page's login: no 匿名登录, as an anonymous account still cannot open packs.
  test('pack page login dialog', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/gacha');
    const loginButton = page.getByTestId(TESTIDS.gachaLoginButton);
    await expect(loginButton).toBeEnabled({ timeout: FIRST_LOAD_TIMEOUT_MS });
    await loginButton.click();
    await expect(page.getByTestId(TESTIDS.loginDialog)).toHaveAccessibleName('登录');
    await expect(page.getByTestId(TESTIDS.homeAnonLoginButton)).toHaveCount(0);
    await expectPage(page, 'login-dialog-gacha', { avatars: true });
  });

  test('admin first screen', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/admin');
    await expect(page.getByTestId(TESTIDS.adminLoginScreen)).toBeVisible();
    await expectPage(page, 'admin-login');
  });
});

/**
 * The admin rooms directory and its diagnosis panel on the local admin mock's data
 * (mocks/adminMock): a seven-player room whose client log spans two pages, and a deleted code
 * whose look-up crosses two room instances while the server log times out. The admin API is
 * answered here, so the page clock is pinned for the read's `until` and the 更新于 time.
 */
const ADMIN_NOW = DIAGNOSED_CREATED_AT + 3 * 3_600_000;
const ADMIN_ROOM_PAGE_LIMIT = 50;

async function routeAdminApi(page: Page): Promise<string[]> {
  const listedRooms = createMockRooms(ADMIN_NOW);
  const listedPlayers = createMockRoomPlayers(ADMIN_NOW);
  const unexpected: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/admin/'),
    async (route) => {
      const request = route.request();
      if (request.resourceType() === 'document') return route.fallback();
      const url = new URL(request.url());
      const [, , rooms, code, leaf] = url.pathname.split('/');
      if (url.pathname === '/admin/session') return route.fulfill({ status: 204 });
      if (url.pathname === '/admin/rooms') {
        return route.fulfill({
          json: {
            rooms: listedRooms.slice(0, ADMIN_ROOM_PAGE_LIMIT),
            total: listedRooms.length,
            page: 1,
            limit: ADMIN_ROOM_PAGE_LIMIT,
          },
        });
      }
      if (rooms === 'rooms' && code !== undefined && leaf === 'players') {
        return route.fulfill({ json: { players: listedPlayers[code] ?? [] } });
      }
      const source = url.searchParams.get('source');
      const until = url.searchParams.get('until');
      if (
        rooms === 'rooms' &&
        code !== undefined &&
        leaf === 'diagnostics' &&
        (source === 'client' || source === 'server') &&
        until !== null
      ) {
        const since = url.searchParams.get('since');
        return route.fulfill({
          json: diagnosticsPage({
            roomCode: code,
            roomId: url.searchParams.get('roomId'),
            source,
            from: since === null ? Date.parse(until) - DIAGNOSTICS_LOOKBACK_MS : Date.parse(since),
            to: Date.parse(until),
            cursor: url.searchParams.get('cursor'),
          }),
        });
      }
      unexpected.push(`${request.method()} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 500, json: { error: 'unexpected admin request' } });
    },
  );
  return unexpected;
}

/** Signs in to the admin workspace (a stored credential) and waits for the rooms directory. */
async function openAdminRooms(page: Page): Promise<string[]> {
  await page.clock.setFixedTime(ADMIN_NOW);
  return loadAdminRooms(page);
}

/**
 * The rooms directory on the real clock. Under Playwright's fixed clock, WebKit with the iPhone
 * description delivers no ResizeObserver notification after a viewport change (a bare page
 * observing one div sees none), so a journey that resizes the window opens the page here; it
 * compares no time text.
 */
async function loadAdminRooms(page: Page): Promise<string[]> {
  const unexpected = await routeAdminApi(page);
  await page.addInitScript(([key, credential]) => window.localStorage.setItem(key, credential), [
    prefixedStorageKey(ADMIN_PASSWORD_KEY),
    'visual',
  ] as const);
  await suppressVersionAnnouncement(page);
  await gotoWithRetry(page, '/admin/rooms');
  await expect(page.getByTestId(TESTIDS.adminRoomDiagnose(DIAGNOSED_ROOM_CODE))).toBeVisible({
    timeout: FIRST_LOAD_TIMEOUT_MS,
  });
  return unexpected;
}

async function openRoomDiagnosis(page: Page): Promise<Locator> {
  await page.getByTestId(TESTIDS.adminRoomDiagnose(DIAGNOSED_ROOM_CODE)).click();
  const panel = page.getByTestId(TESTIDS.adminRoomDiagnosis);
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toBeVisible();
  // The player names come from a separate read: wait until they replace the id fallback.
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('林间听雨（房主）');
  await page.mouse.move(0, 0);
  return panel;
}

/** Expands room 1001's participants below its row and waits for their table. */
async function expandRoomParticipants(page: Page): Promise<void> {
  await page.getByTestId(TESTIDS.adminRoomToggle('1001')).click();
  await expect(page.getByTestId(TESTIDS.adminRoomDetail('1001'))).toContainText('纸飞机');
  await page.mouse.move(0, 0);
}

declare global {
  interface Window {
    reportWindowError(message: string): Promise<void>;
  }
}

/**
 * Records every window `error` event from the first script on. A ResizeObserver loop is reported
 * as a window `error` event without an error object; Chromium's `pageerror` leaves it out, so the
 * window's own event is the record. Uncaught exceptions also fail the test through
 * `failOnPageError`; console errors are not recorded here, since the local worker answers the
 * load-timing beacon with 500 on every screen (its `LOAD_TIMING` binding is undefined).
 */
async function recordWindowErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  await page.exposeFunction('reportWindowError', (message: string) => {
    errors.push(message);
  });
  await page.addInitScript(() => {
    window.addEventListener('error', (event) => {
      void window.reportWindowError(event.message);
    });
  });
  return errors;
}

/** The expanded room's details cell span, and the header cells the table declares and draws. */
async function readDetailsSpan(
  page: Page,
  code: string,
): Promise<{ span: number; declared: number; drawn: number }> {
  return page.getByTestId(TESTIDS.adminRoomDetail(code)).evaluate((detail) => {
    const cell = detail.closest('td');
    const header = cell?.closest('table')?.tHead?.rows[0];
    if (cell == null || header === undefined) throw new Error('Details cell outside its table');
    const cells = [...header.cells];
    return {
      span: cell.colSpan,
      declared: cells.length,
      drawn: cells.filter((column) => getComputedStyle(column).display !== 'none').length,
    };
  });
}

/**
 * A room stays expanded while the window crosses the narrow table's breakpoints both ways (a turn
 * of the phone, a foldable opened and closed): its details cell keeps spanning exactly the drawn
 * columns, and the resize raises no error (a ResizeObserver loop shows up as one).
 */
async function expectExpandedRoomFollowsResize(page: Page): Promise<void> {
  const errors = await recordWindowErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const unexpected = await loadAdminRooms(page);
  await expandRoomParticipants(page);
  const wide = await readDetailsSpan(page, '1001');
  expect(wide.drawn, 'every column drawn in a wide window').toBe(wide.declared);
  expect(wide.span).toBe(wide.drawn);
  await page.setViewportSize({ width: 390, height: 664 });
  // The span follows a resize observer; headless WebKit can deliver its notification a second or
  // more after the resize.
  await expect
    .poll(async () => {
      const narrow = await readDetailsSpan(page, '1001');
      return narrow.drawn < narrow.declared && narrow.span === narrow.drawn;
    }, 'columns stepped aside and the span on the drawn ones')
    .toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect
    .poll(async () => {
      const back = await readDetailsSpan(page, '1001');
      return back.drawn === back.declared && back.span === back.drawn;
    }, 'every column back and the span over all of them')
    .toBe(true);
  expect(errors).toEqual([]);
  expect(unexpected).toEqual([]);
}

async function lookUpDeletedRoom(page: Page): Promise<void> {
  await page.getByTestId(TESTIDS.adminRoomLookupCode).fill(DELETED_ROOM_CODE);
  await page.getByTestId(TESTIDS.adminRoomLookupSubmit).click();
  await expect(page.getByTestId(TESTIDS.adminRoomTimelineSourceAlert)).toContainText(
    '服务端日志查询超时',
  );
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('另一个同号房间');
  await page.mouse.move(0, 0);
}

test.describe('Visual — admin rooms and diagnosis', () => {
  test('admin rooms directory', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expectPage(page, 'admin-rooms');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms directory, a room expanded', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expandRoomParticipants(page);
    await expectPage(page, 'admin-rooms-expanded');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms, a room expanded across window resizes', async ({ page }) => {
    await expectExpandedRoomFollowsResize(page);
  });

  test('admin room diagnosis: opened, a row expanded, anomalies only', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    const panel = await openRoomDiagnosis(page);
    await expect(panel).toContainText('#2705 房间诊断');
    await expectPage(page, 'admin-room-diagnosis', { extent: 'viewport' });
    const anomaly = page.getByTestId(TESTIDS.adminRoomTimelineToggle('anomaly')).first();
    await anomaly.click();
    await expect.poll(() => isFoldOpen(anomaly)).toBe(true);
    await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('room.socket.closed');
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-expanded', { extent: 'viewport' });
    await page.getByTestId(TESTIDS.adminRoomTimelineAnomaliesOnly).click();
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineToggle('normal'))).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-anomalies', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });

  test('admin room diagnosis: a deleted code, then its older page', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await lookUpDeletedRoom(page);
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineMore)).toContainText('之前的还没读取');
    await expectPage(page, 'admin-room-diagnosis-deleted', { extent: 'viewport' });
    await page.getByTestId(TESTIDS.adminRoomTimelineLoadEarlier).click();
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineMore)).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-deleted-earlier', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });
});

/** The sizes the admin rooms page and its panel are drawn at beside 390×844 (centred card under 840, side panel from 840). */
const ADMIN_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 466, height: 600 },
  { width: 700, height: 900 },
  { width: 806, height: 540 },
  { width: 844, height: 390 },
  { width: 890, height: 580 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
] as const;

for (const viewport of ADMIN_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`;
  test.describe(`Visual — admin rooms, window ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    test(`admin rooms and diagnosis at ${size}`, async ({ page }) => {
      const unexpected = await openAdminRooms(page);
      await expectPage(page, `admin-rooms__${size}`, { extent: 'viewport' });
      await openRoomDiagnosis(page);
      await expectPage(page, `admin-room-diagnosis__${size}`, { extent: 'viewport' });
      expect(unexpected).toEqual([]);
    });

    test(`admin rooms with a room expanded at ${size}`, async ({ page }) => {
      const unexpected = await openAdminRooms(page);
      await expandRoomParticipants(page);
      // A short window opens the details below its first screen: bring them into the shot.
      await page.getByTestId(TESTIDS.adminRoomDetail('1001')).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await expectPage(page, `admin-rooms-expanded__${size}`);
      expect(unexpected).toEqual([]);
    });
  });
}

test.describe('Visual — admin rooms, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('admin rooms and diagnosis, WebKit', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expectPage(page, 'admin-rooms-webkit-iphone', { extent: 'viewport' });
    await openRoomDiagnosis(page);
    await expectPage(page, 'admin-room-diagnosis-webkit-iphone', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });

  test('admin rooms with a room expanded, WebKit', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expandRoomParticipants(page);
    await expectPage(page, 'admin-rooms-expanded-webkit-iphone');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms, a room expanded across window resizes, WebKit', async ({ page }) => {
    await expectExpandedRoomFollowsResize(page);
  });
});

/** Fixed werewolf camp counts for the settings 战绩 card (20 games: 30% / 25% / 35% / 10%). */
const SETTINGS_WEREWOLF_STATS: WerewolfPublicStats = {
  gameType: 'werewolf',
  campStats: { total: 20, counts: { wolf: 6, god: 5, villager: 7, third: 2 } },
  nextVisibilityAt: null,
};

/**
 * The match history's sample data (the B「战报牌」sample, docs/DESIGN.md「历史对局」): the
 * history tests below pin the browser to UTC+8, so a match's `day` and `time` read as written.
 */
const MATCH_TIME_ZONE = 'Asia/Shanghai';
const MATCH_UTC_OFFSET_HOURS = 8;

/** A finished match's list fields, completed on 2026-12-`day` at `time` (「22:41」) in UTC+8. */
function matchAt(matchId: string, day: number, time: string, practice = false) {
  const [hours, minutes] = time.split(':').map(Number);
  if (hours === undefined || minutes === undefined) {
    throw new Error(`[FAIL-FAST] Bad match time ${time}`);
  }
  const completedAt = Date.UTC(2026, 11, day, hours - MATCH_UTC_OFFSET_HOURS, minutes);
  return { matchId, completedAt, practice };
}

/** One recorded seat (`seat` as shown, from 1); every fact the game does not record is null. */
function matchSeat(
  seat: number,
  facts: {
    readonly role?: string;
    readonly team?: string;
    readonly outcome?: 'win' | 'loss' | 'draw' | null;
    readonly score?: number;
    readonly details?: Readonly<Record<string, number>>;
  },
) {
  return {
    seat: seat - 1,
    role: facts.role ?? null,
    team: facts.team ?? null,
    outcome: facts.outcome ?? null,
    score: facts.score ?? null,
    details: facts.details ?? null,
  };
}

/** A table's player: name null for an anonymous player, avatar a builtin portrait id or null. */
function matchPlayer(
  seat: ReturnType<typeof matchSeat>,
  displayName: string | null,
  avatar: string | null,
  { isSelf = false, isTarget = false }: { readonly isSelf?: boolean; readonly isTarget?: boolean },
) {
  return {
    ...seat,
    displayName,
    avatarUrl: avatar === null ? null : `builtin://${avatar}`,
    isSelf,
    isTarget,
  };
}

interface MatchDetailFixture {
  readonly matchId: string;
  readonly completedAt: number;
  readonly practice: boolean;
  readonly roomCode: string;
  readonly players: readonly object[];
}

/**
 * Serves `gameType`'s match history: the first page (`items`, then `nextCursor`), a second page
 * that waits for `secondPage` (empty), and each table in `details` at its match id.
 */
async function routeMatchHistory(
  page: Page,
  gameType: string,
  items: readonly object[],
  details: readonly MatchDetailFixture[],
  {
    nextCursor = null,
    secondPage,
  }: { readonly nextCursor?: string | null; readonly secondPage?: Promise<void> } = {},
): Promise<void> {
  await page.route(
    new RegExp(`/api/games/${gameType}/users/[^/]+/history(\\?.*)?$`),
    async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      if (cursor !== null) {
        if (secondPage === undefined) throw new Error('[FAIL-FAST] No second page was planned');
        await secondPage;
        await fulfillApi(route, { items: [], nextCursor: null });
        return;
      }
      await fulfillApi(route, { items, nextCursor });
    },
  );
  for (const detail of details) {
    await page.route(
      new RegExp(`/api/games/${gameType}/users/[^/]+/history/${detail.matchId}$`),
      (route) => fulfillApi(route, detail),
    );
  }
}

/**
 * Answers an API request with `json`: the real response's status line and headers are kept (the
 * API is on another origin, so its CORS headers must stay), its body and status replaced.
 */
async function fulfillApi(route: Route, json: object): Promise<void> {
  const response = await route.fetch();
  await route.fulfill({ response, status: 200, json });
}

const LONGEST_MATCH_NAME = '这个昵称真的非常非常长也要完整展示出来';

/**
 * A werewolf history (no outcome): ten matches and a next page, one a practice table; the first
 * match's 12-seat table with four wolves, four gods, three villagers and a third-party seat, long
 * and missing names, the viewer the player whose history is open (seat 7).
 */
async function routeWerewolfHistory(page: Page): Promise<void> {
  const list = [
    [15, '22:41', 12, 7, 'seer', 'god', false],
    [15, '21:03', 12, 3, 'wolfKing', 'wolf', false],
    [14, '23:58', 12, 11, 'cupid', 'third', false],
    [14, '22:10', 12, 1, 'villager', 'villager', false],
    [13, '20:30', 9, 5, 'witch', 'god', false],
    [12, '21:15', 5, 2, 'wolf', 'wolf', true],
    [11, '22:45', 12, 12, 'wolfRobot', 'wolf', false],
    [10, '20:05', 10, 9, 'hunter', 'god', false],
    [8, '23:20', 12, 4, 'wildChild', 'third', false],
    [6, '19:40', 12, 6, 'guard', 'god', false],
  ] as const;
  const items = list.map(([day, time, playerCount, seat, role, team, practice], index) => ({
    ...matchAt(String(50 - index), day, time, practice),
    ...matchSeat(seat, { role, team }),
    playerCount,
  }));
  const table = [
    [1, '小林', 'piper', 'villager', 'villager'],
    [2, LONGEST_MATCH_NAME, null, 'wolf', 'wolf'],
    [3, '阿什·骷髅法师', 'crow', 'wolfKing', 'wolf'],
    [4, null, null, 'witch', 'god'],
    [5, '今晚不刀我好吗', 'dancer', 'hunter', 'god'],
    [6, '夜猫子', 'psychic', 'villager', 'villager'],
    [7, '小王', 'plagueDoctor', 'seer', 'god'],
    [8, '狼队友别跳了求你了', 'knight', 'hiddenWolf', 'wolf'],
    [9, '平民本民', null, 'villager', 'villager'],
    [10, '守护者', 'idiot', 'guard', 'god'],
    [11, 'MoonlightWanderer', 'thief', 'cupid', 'third'],
    [12, '机械之心', 'wildChild', 'wolfRobot', 'wolf'],
  ] as const;
  await routeMatchHistory(
    page,
    'werewolf',
    items,
    [
      {
        ...matchAt('50', 15, '22:41'),
        roomCode: '4827',
        players: table.map(([seat, name, avatar, role, team]) =>
          matchPlayer(matchSeat(seat, { role, team }), name, avatar, {
            isSelf: seat === 7,
            isTarget: seat === 7,
          }),
        ),
      },
    ],
    { nextCursor: 'more' },
  );
}

/**
 * An Avalon history seen from another player's profile: ten matches (one practice) and a second
 * page that waits for `secondPage`; the first match's 7-seat table won by the good side, the
 * second's (the same seats) won by the evil side; the open history is seat 4's, the viewer seat 6.
 */
async function routeAvalonHistory(page: Page, secondPage: Promise<void>): Promise<void> {
  const list = [
    [15, '23:12', 7, 4, 'merlin', 'good', 'win', false],
    [15, '22:20', 7, 2, 'assassin', 'evil', 'loss', false],
    [14, '21:48', 10, 9, 'loyalServant', 'good', 'win', false],
    [14, '20:55', 10, 1, 'morgana', 'evil', 'win', false],
    [13, '22:02', 5, 3, 'percival', 'good', 'loss', true],
    [12, '23:30', 8, 6, 'loyalServant', 'good', 'loss', false],
    [11, '21:10', 9, 8, 'mordred', 'evil', 'win', false],
    [10, '22:40', 6, 5, 'oberon', 'evil', 'loss', false],
    [9, '21:30', 7, 7, 'minion', 'evil', 'win', false],
    [8, '20:15', 8, 2, 'merlin', 'good', 'win', false],
  ] as const;
  const items = list.map(
    ([day, time, playerCount, seat, role, team, outcome, practice], index) => ({
      ...matchAt(String(100 - index), day, time, practice),
      ...matchSeat(seat, { role, team, outcome }),
      playerCount,
    }),
  );
  const table = [
    [1, '小明', 'piper', 'loyalServant', 'good'],
    [2, '坏人先投反对', 'crow', 'assassin', 'evil'],
    [3, LONGEST_MATCH_NAME, null, 'percival', 'good'],
    [4, '湖中仙女', 'dancer', 'merlin', 'good'],
    [5, null, null, 'morgana', 'evil'],
    [6, '小王', 'plagueDoctor', 'loyalServant', 'good'],
    [7, '奥伯伦本伦', 'knight', 'oberon', 'evil'],
  ] as const;
  const tableWonBy = (winner: 'good' | 'evil') =>
    table.map(([seat, name, avatar, role, team]) =>
      matchPlayer(
        matchSeat(seat, { role, team, outcome: team === winner ? 'win' : 'loss' }),
        name,
        avatar,
        { isSelf: seat === 6, isTarget: seat === 4 },
      ),
    );
  await routeMatchHistory(
    page,
    'avalon',
    items,
    [
      { ...matchAt('100', 15, '22:20'), roomCode: '2219', players: tableWonBy('good') },
      { ...matchAt('99', 15, '22:20'), roomCode: '2219', players: tableWonBy('evil') },
    ],
    { nextCursor: 'more', secondPage },
  );
}

/**
 * A Decrypto history (team and outcome, one each of win, draw and loss, one practice) and the
 * drawn match's 6-seat table; the viewer is the player whose history is open (seat 3).
 */
async function routeDecryptoHistory(page: Page): Promise<void> {
  const list = [
    [15, '22:55', 6, 2, 'blue', 'win', false],
    [14, '21:20', 8, 5, 'purple', 'draw', false],
    [13, '20:40', 4, 1, 'purple', 'loss', true],
    [12, '22:30', 6, 4, 'blue', 'loss', false],
  ] as const;
  const items = list.map(([day, time, playerCount, seat, team, outcome, practice], index) => ({
    ...matchAt(String(10 - index), day, time, practice),
    ...matchSeat(seat, { team, outcome }),
    playerCount,
  }));
  const table = [
    [1, '小明', 'piper', 'blue'],
    [2, LONGEST_MATCH_NAME, null, 'purple'],
    [3, '小王', 'plagueDoctor', 'blue'],
    [4, '密码破译员', 'crow', 'purple'],
    [5, null, null, 'blue'],
    [6, '拦截之王', 'knight', 'purple'],
  ] as const;
  await routeMatchHistory(page, 'decrypto', items, [
    {
      ...matchAt('9', 14, '21:20'),
      roomCode: '3051',
      players: table.map(([seat, name, avatar, team]) =>
        matchPlayer(matchSeat(seat, { team, outcome: 'draw' }), name, avatar, {
          isSelf: seat === 3,
          isTarget: seat === 3,
        }),
      ),
    },
  ]);
}

/** Brings a table's last seat into the detail sheet's view (the sheet body scrolls). */
async function scrollMatchTableToEnd(page: Page, lastSeat: number): Promise<void> {
  await page.getByTestId(TESTIDS.matchHistoryTile(lastSeat - 1)).scrollIntoViewIfNeeded();
}

/** Picks a game in the statistics card's game drop-down. */
async function pickStatsGame(page: Page, gameType: string): Promise<void> {
  const trigger = page.getByTestId(TESTIDS.settingsStatsGameSelect);
  await openSelectSheet(trigger);
  await page.getByTestId(TESTIDS.selectOption(await selectFieldOf(trigger), gameType)).click();
  await expect(await selectSheetOf(trigger)).toBeHidden();
}

/** Opens the settings statistics' history page of `gameType`. */
async function openMatchHistory(page: Page, gameType: string): Promise<void> {
  await openSettingsWithStatistics(page);
  if (gameType !== 'werewolf') await pickStatsGame(page, gameType);
  await page.getByTestId(TESTIDS.matchHistoryTab).click();
}

/**
 * Opens 设置 with the 战绩 card. The card renders only for an account with growth data, so the
 * guest binds an email (sign-up needs no verification). The local API keeps its database between
 * runs, so each run binds its own address (masked) under a fixed nickname. Camp statistics show
 * only for games that ended two hours ago, which no test run has: the werewolf stats response is
 * answered with fixed counts.
 */
async function openSettingsWithStatistics(page: Page): Promise<void> {
  await page.route('**/api/games/werewolf/users/*/stats', async (route) => {
    // Fetch the real response and replace only its body: it keeps the status and the CORS
    // headers of the API, which is on another origin than the page.
    const response = await route.fetch();
    await route.fulfill({ response, json: SETTINGS_WEREWOLF_STATS });
  });
  await bindVisualAccount(page, 'visual-settings');
  await expect(page.getByTestId(TESTIDS.settingsStatsCard)).toContainText('35%');
}

/**
 * Turns the guest into a registered account from 设置 (sign-up needs no verification), leaving
 * 设置 open. The local API keeps its database between runs, so each run binds its own address
 * under the fixed nickname `name`.
 */
async function bindVisualAccount(page: Page, name: string): Promise<void> {
  await new HomePage(page).clickSettings();
  await page.getByTestId(TESTIDS.settingsBindEmailButton).click();
  const dialog = page.getByTestId(TESTIDS.loginDialog);
  await expect(dialog).toHaveAccessibleName('绑定邮箱');
  await dialog.getByTestId(TESTIDS.loginEmailInput).fill(`${name}-${randomUUID()}@example.com`);
  await dialog.getByTestId(TESTIDS.loginPasswordInput).fill(`${name}-password`);
  await dialog.getByTestId(TESTIDS.loginDisplayNameInput).fill(name);
  await dialog.getByTestId(TESTIDS.loginEmailSubmit).click();
  await expect(dialog).toBeHidden();
}

/** Every reward id, unlocked for the appearance frame grid's shots. */
const ALL_REWARD_IDS = REWARD_POOL.map((item) => item.id);
/** Scrolls the frame grid so the panel edge and the footer each cut a row through its art at 390×844. */
const APPEARANCE_FRAMES_SCROLL_PX = 200;

/** The element's laid-out width; it must be rendered. */
async function laidOutWidth(element: Locator): Promise<number> {
  const box = await element.boundingBox();
  if (box === null) throw new Error('the element must be laid out');
  return box.width;
}

/** A drop-down trigger's test id, the root of its sheet's and rows' ids. */
async function selectFieldOf(trigger: Locator): Promise<string> {
  const field = await trigger.getAttribute('data-testid');
  if (field === null) throw new Error('the drop-down trigger must carry a test id');
  return field;
}

/** The value a drop-down's trigger shows (`TESTIDS.selectValue` of the trigger's test id). */
async function selectValueOf(trigger: Locator): Promise<Locator> {
  return trigger.page().getByTestId(TESTIDS.selectValue(await selectFieldOf(trigger)));
}

/** The pick sheet a drop-down's trigger opens (`TESTIDS.selectSheet` of the trigger's test id). */
async function selectSheetOf(trigger: Locator): Promise<Locator> {
  return trigger.page().getByTestId(TESTIDS.selectSheet(await selectFieldOf(trigger)));
}

/** Opens a drop-down's pick sheet from its trigger and returns the sheet once it shows. */
async function openSelectSheet(trigger: Locator): Promise<Locator> {
  await trigger.click();
  const sheet = await selectSheetOf(trigger);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Closes an open pick sheet without a pick (Escape), as a user backing out. */
async function closeSelectSheet(sheet: Locator): Promise<void> {
  await sheet.page().keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

/**
 * The rows of a drop-down's open sheet, in order, each located by its own test id
 * (`TESTIDS.selectOption`). The values are read from the rows the sheet rendered (`data-value`),
 * so the list is the page's, not a copy kept here.
 */
async function selectRowsOf(trigger: Locator, sheet: Locator): Promise<Locator[]> {
  const field = await selectFieldOf(trigger);
  const values = await sheet.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLElement>('[role="option"]'), (row) => {
      const { value } = row.dataset;
      if (value === undefined) throw new Error('a pick sheet row must carry its value');
      return value;
    }),
  );
  return values.map((value) => trigger.page().getByTestId(TESTIDS.selectOption(field, value)));
}

/** The number of rows a drop-down offers, read from its open sheet. */
async function selectOptionCount(trigger: Locator): Promise<number> {
  const sheet = await openSelectSheet(trigger);
  const count = (await selectRowsOf(trigger, sheet)).length;
  await closeSelectSheet(sheet);
  return count;
}

/** A row's box and its sheet's scrolling body's visible span, in viewport pixels. */
async function rowInSheet(
  row: Locator,
): Promise<{ top: number; bottom: number; height: number; viewTop: number; viewBottom: number }> {
  return row.evaluate((element) => {
    const scroller = element.closest('[data-sheet-scroller]');
    if (scroller === null) throw new Error('the row must sit in a sheet body');
    const box = element.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return {
      top: box.top,
      bottom: box.bottom,
      height: box.height,
      viewTop: view.top,
      viewBottom: view.bottom,
    };
  });
}

/**
 * Asserts a fitted drop-down (`OptionSelect`, `LabeledSelect`) keeps one width whichever option is
 * picked and draws every label whole, with no ellipsis. Each row is picked from the sheet the
 * trigger opens. Leaves the last option picked.
 */
async function expectSelectFitsEveryOption(trigger: Locator): Promise<void> {
  await expect(trigger).toBeVisible();
  await trigger.evaluate(async (element) => {
    await element.ownerDocument.fonts.ready;
  });
  const width = await laidOutWidth(trigger);
  expect(width, 'the drop-down must be laid out').toBeGreaterThan(0);
  const count = await selectOptionCount(trigger);
  expect(count, 'the drop-down must offer options').toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const sheet = await openSelectSheet(trigger);
    const row = (await selectRowsOf(trigger, sheet))[index];
    if (row === undefined) throw new Error(`the drop-down lost its row ${index}`);
    const label = (await row.innerText()).trim();
    await row.click();
    await expect(sheet).toBeHidden();
    const value = await selectValueOf(trigger);
    await expect(value).toHaveText(label);
    expect(await laidOutWidth(trigger)).toBe(width);
    await expectNoInlineOverflow(trigger);
    // The value is drawn whole, not cut to an ellipsis: the trigger fits its widest label.
    await expectNoInlineOverflow(value);
    await expectChevronClearOfValue(trigger, value);
  }
}

/** Select.css `span.select-trigger` gap: tokens.css `--space-tight`. */
const SELECT_CHEVRON_GAP_PX = 4;

/** The chevron keeps the trigger's gap from the shown value, even when it is the widest label. */
async function expectChevronClearOfValue(trigger: Locator, value: Locator): Promise<void> {
  const valueBox = await value.boundingBox();
  const chevronBox = await trigger
    .page()
    .getByTestId(TESTIDS.selectChevron(await selectFieldOf(trigger)))
    .boundingBox();
  if (valueBox === null || chevronBox === null) {
    throw new Error('the drop-down value and chevron must be laid out');
  }
  // Boxes are fractional (layout units); half a pixel absorbs their rounding, not a narrower gap.
  expect(chevronBox.x - (valueBox.x + valueBox.width)).toBeGreaterThanOrEqual(
    SELECT_CHEVRON_GAP_PX - 0.5,
  );
}

/**
 * Creates a toolbox room and opens its settings' identity setup (the pushed step), with identities
 * on. Returns once the step shows with its back key focused.
 */
async function openToolboxIdentitySetup(page: Page): Promise<void> {
  // Party tools open from their own home card, not the game picker (HomePage.test precedent).
  await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
  await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
  const room = new RoomPage(page);
  await room.waitForReady('created');
  await room.openSettings();
  await page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identity')).check();
  await page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identityConfig')).click();
  await expect(page.getByTestId(TESTIDS.panelSubpageBack)).toBeFocused();
  await expect(page.getByTestId(TESTIDS.gameConfigSubmit('toolbox-identity'))).toHaveText('完成');
}

/**
 * Opens the identity setup and adds identities up to the most a toolbox allows, the last one
 * given a name of the longest length. Returns the identity drop-down's trigger, the last identity
 * picked.
 */
async function fillToolboxIdentitiesToMax(page: Page): Promise<Locator> {
  await openToolboxIdentitySetup(page);
  const identities = page.getByTestId(TESTIDS.toolboxIdentitySelect);
  for (let added = 1; added <= TOOLBOX_IDENTITY_MAX_ADDED; added += 1) {
    await page.getByTestId(TESTIDS.toolboxIdentityAddButton).click();
    // A new identity is picked at once and, unnamed, shows as「身份 n」(toolboxIdentityDraft).
    await expect(await selectValueOf(identities)).toHaveText(`身份 ${added + 1}`);
  }
  await page.getByTestId(TESTIDS.toolboxIdentityNameField).fill(LONGEST_TOOLBOX_IDENTITY_NAME);
  await expect(await selectValueOf(identities)).toHaveText(LONGEST_TOOLBOX_IDENTITY_NAME);
  return identities;
}

/**
 * Asserts a long drop-down's sheet opens on its picked row: a middle row (the 15th) sits at the
 * centre of the sheet's scrolling body, within half a row; the last row (picked on return) is
 * wholly in view, as the body can only scroll to its end. Leaves the sheet open on the last row.
 */
async function expectSheetOpensOnPicked(trigger: Locator): Promise<void> {
  const middle = 14;
  let sheet = await openSelectSheet(trigger);
  const rows = await selectRowsOf(trigger, sheet);
  const middleRow = rows[middle];
  const lastRow = rows.at(-1);
  if (middleRow === undefined || lastRow === undefined) {
    throw new Error('the sheet must list more than 15 rows');
  }
  await middleRow.click();
  await expect(sheet).toBeHidden();
  sheet = await openSelectSheet(trigger);
  const centred = await rowInSheet(middleRow);
  expect(
    Math.abs((centred.top + centred.bottom) / 2 - (centred.viewTop + centred.viewBottom) / 2),
    'the picked row opens at the centre of the sheet',
  ).toBeLessThanOrEqual(centred.height / 2);
  await lastRow.click();
  await expect(sheet).toBeHidden();
  sheet = await openSelectSheet(trigger);
  const last = await rowInSheet(lastRow);
  expect(last.top, 'the last row opens wholly in view').toBeGreaterThanOrEqual(last.viewTop);
  expect(last.bottom).toBeLessThanOrEqual(last.viewBottom);
}

appTest.describe('Visual — signed-in pages', () => {
  appTest('home, join dialog and settings', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await expectPage(page, 'home', { avatars: true });
    await openJoinRoomDialog(page);
    await expectPage(page, 'join-room-dialog', { avatars: true });
    await page.getByTestId(TESTIDS.joinRoomCancelButton).click();
    await expect(page.getByTestId(TESTIDS.joinRoomDialog)).toBeHidden();
    await new HomePage(page).clickSettings();
    await expect(page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('设置');
    await expectPage(page, 'settings', { avatars: true });
  });

  appTest('room loading artwork decodes while joining from home', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await expectPageArtDecoded(page, true);
    // Hold the room lookup so that the loading screen stays mounted for the decode check.
    await page.evaluate(() => {
      const send = window.fetch.bind(window);
      window.fetch = (input, init) =>
        new URL(input instanceof Request ? input.url : input, location.href).pathname.endsWith(
          '/room/get',
        )
          ? new Promise<Response>(() => undefined)
          : send(input, init);
    });
    await openJoinRoomDialog(page);
    await enterRoomCodeViaNumPad(page, '1234');
    await submitJoinRoom(page);
    await expect(page.getByTestId(TESTIDS.loadingScreen)).toContainText('正在查找房间');
    await expectPageArtDecoded(page, false);
  });

  appTest('settings with statistics', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await expectPage(app.page, 'settings-statistics', { avatars: true });
    // Every key of the page held: the entries, the unlocks row with its progress bar, the header.
    await expectPagePressed(app.page, 'settings-statistics-pressed', '[data-press]', {
      avatars: true,
    });
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    // The pack tabs of this bound account (an anonymous one sees no packs), the current one and
    // the other: captured tab by tab, as the pack stack below is printed at random.
    await gotoWithRetry(app.page, '/gacha');
    const currentPackTab = app.page.getByTestId(TESTIDS.gachaPackTab('normal'));
    const otherPackTab = app.page.getByTestId(TESTIDS.gachaPackTab('golden'));
    await expect(currentPackTab).toHaveAttribute('aria-selected', 'true');
    await app.page.mouse.move(0, 0);
    const packTabs = pressKeysOf(TESTIDS.gachaPackTab, 'normal');
    await holdPressed(app.page, packTabs);
    await expect(currentPackTab).toHaveScreenshot('gacha-pack-tab-current-pressed.png');
    await expect(otherPackTab).toHaveScreenshot('gacha-pack-tab-other-pressed.png');
    await expectHeldKeysReadable(app.page, packTabs);
  });

  // The match history (docs/DESIGN.md「历史对局」), on the B sample's data: dates read in UTC+8.
  appTest.describe('match history', () => {
    appTest.use({ timezoneId: MATCH_TIME_ZONE });

    // A werewolf list (no outcome: the date and a chevron, no recent form) with a next page, and
    // a 12-seat table: four wolves, four gods, three villagers (each block without an orphan
    // seat) and a third-party seat; long and missing names, the viewer outlined with 「我」.
    appTest('match history, werewolf list and 12-seat table', async ({ app }) => {
      const { page } = app;
      await routeWerewolfHistory(page);
      await openMatchHistory(page, 'werewolf');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('45'))).toContainText('练习局');
      await page.mouse.move(0, 0);
      await expectPage(page, 'match-history-list', { avatars: true });
      await page.getByTestId(TESTIDS.matchHistoryEntry('50')).click();
      const detail = page.getByTestId(TESTIDS.matchHistoryDetail);
      await expect(detail).toContainText('匿名玩家');
      await expect(page.getByTestId(TESTIDS.matchHistoryTile(6))).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expectPage(page, 'match-history-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
      await scrollMatchTableToEnd(page, 11);
      await expectPage(page, 'match-history-detail-end', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // A two-side game: the recent form over the first page, the stamps, a practice match; one
    // card held down while the next page loads. Each table below is the only sheet its page
    // opens, from the page's top (the click scrolls its card into view behind the sheet), on a
    // page that captured nothing before it: a sheet reopened after Escape, opened from a card
    // scrolled to the top, or opened after the list's own captures has drawn its body about 0.3px
    // apart, or its portraits resampled differently, from run to run in Chromium, for a reason
    // not found.
    appTest('match history, avalon list', async ({ app }) => {
      const { page } = app;
      const secondPage = Promise.withResolvers<void>();
      await routeAvalonHistory(page, secondPage.promise);
      await openMatchHistory(page, 'avalon');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('100'))).toContainText('梅林');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toHaveAttribute('aria-busy', 'true');
      // Back to the top: the page bar stays on screen, so a full-page capture taken scrolled
      // down would print it over the list.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectPagePressed(
        page,
        'match-history-avalon-list-pressed',
        `[data-press][data-testid="${TESTIDS.matchHistoryEntry('99')}"]`,
        { avatars: true },
      );
      await page.mouse.move(0, 0);
    });

    // The open history's side winning (the winners' block first).
    appTest('match history, avalon table', async ({ app }) => {
      const { page } = app;
      await routeAvalonHistory(page, Promise.resolve());
      await openMatchHistory(page, 'avalon');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId(TESTIDS.matchHistoryEntry('100')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('好人获胜');
      await expectPage(page, 'match-history-avalon-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // The other side winning: the open history's side lost.
    appTest('match history, avalon table the other side won', async ({ app }) => {
      const { page } = app;
      await routeAvalonHistory(page, Promise.resolve());
      await openMatchHistory(page, 'avalon');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId(TESTIDS.matchHistoryEntry('99')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('坏人获胜');
      await expectPage(page, 'match-history-avalon-detail-other', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // A two-team game: the three stamps and the drawn table (the gold banner, both teams' blocks
    // in their team ink).
    appTest('match history, decrypto list and drawn table', async ({ app }) => {
      const { page } = app;
      await routeDecryptoHistory(page);
      await openMatchHistory(page, 'decrypto');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('10'))).toBeVisible();
      await page.mouse.move(0, 0);
      await expectPage(page, 'match-history-decrypto-list', { avatars: true });
      await page.getByTestId(TESTIDS.matchHistoryEntry('9')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('平局');
      await expectPage(page, 'match-history-decrypto-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // Games without roles: each card heads with the game's own count, the cover in place of art
    // (你画我猜 and 画里有话 on the sample's data; 瞎掰王, 画画接龙, 故事接龙 and 找不同 with
    // their own counts).
    appTest('match history, games without roles', async ({ app }) => {
      const { page } = app;
      const rows = (
        list: readonly (readonly [number, string, number, number, object, boolean])[],
      ) =>
        list.map(([day, time, playerCount, seat, facts, practice], index) => ({
          ...matchAt(String(20 - index), day, time, practice),
          ...matchSeat(seat, facts),
          playerCount,
        }));
      const games = [
        [
          'drawguess',
          rows([
            [15, '20:12', 8, 3, { score: 286, details: { rank: 1 } }, false],
            [14, '22:31', 6, 1, { score: 140, details: { rank: 4 } }, false],
            [13, '21:05', 4, 2, { score: 95, details: { rank: 2 } }, true],
            [12, '19:48', 10, 7, { score: 210, details: { rank: 2 } }, false],
          ]),
        ],
        [
          'drawbluff',
          rows([
            [15, '21:40', 7, 4, { details: { correctGuesses: 3, fooledPlayers: 2 } }, false],
            [14, '22:05', 6, 1, { details: { correctGuesses: 0, fooledPlayers: 5 } }, false],
            [13, '20:50', 4, 3, { details: { correctGuesses: 2, fooledPlayers: 0 } }, true],
            [11, '23:10', 9, 6, { details: { correctGuesses: 5, fooledPlayers: 1 } }, false],
          ]),
        ],
        [
          'fibking',
          rows([
            [
              15,
              '21:30',
              6,
              2,
              { details: { fibberRounds: 2, guesserRounds: 3, honestRounds: 1 } },
              false,
            ],
            [
              14,
              '20:10',
              4,
              4,
              { details: { fibberRounds: 1, guesserRounds: 2, honestRounds: 0 } },
              true,
            ],
          ]),
        ],
        [
          'pictionary',
          rows([
            [15, '21:30', 6, 2, { details: { drawingSubmissions: 3, textSubmissions: 2 } }, false],
            [14, '20:10', 4, 4, { details: { drawingSubmissions: 2, textSubmissions: 2 } }, true],
          ]),
        ],
        [
          'storyrelay',
          rows([
            [15, '21:30', 6, 2, { details: { paragraphsSubmitted: 4 } }, false],
            [14, '20:10', 4, 4, { details: { paragraphsSubmitted: 3 } }, true],
          ]),
        ],
        [
          'spotmatch',
          rows([
            [
              15,
              '21:30',
              6,
              2,
              { outcome: 'win', details: { correctCards: 7, mistakes: 2 } },
              false,
            ],
            [
              14,
              '20:10',
              4,
              4,
              { outcome: 'loss', details: { correctCards: 3, mistakes: 4 } },
              true,
            ],
          ]),
        ],
      ] as const;
      for (const [gameType, items] of games) await routeMatchHistory(page, gameType, items, []);
      await openSettingsWithStatistics(page);
      await page.getByTestId(TESTIDS.matchHistoryTab).click();
      for (const [gameType] of games) {
        await pickStatsGame(page, gameType);
        await expect(page.getByTestId(TESTIDS.matchHistoryEntry('20'))).toBeVisible();
        await page.mouse.move(0, 0);
        await expectPage(page, `match-history-${gameType}-list`, { avatars: true });
      }
    });

    // No match yet: the game's cover and one line, nothing more.
    appTest('match history, empty', async ({ app }) => {
      const { page } = app;
      await routeMatchHistory(page, 'werewolf', [], []);
      await openMatchHistory(page, 'werewolf');
      await expect(page.getByTestId(TESTIDS.matchHistoryEmpty)).toHaveText('还没有狼人杀对局');
      await expectPage(page, 'match-history-empty', { avatars: true });
    });
  });

  // The game drop-down's pick sheet: twelve games with their cover or icon, the default game picked.
  appTest('settings statistics game sheet', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await openSelectSheet(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-stats-11', { randomText: 'hide', extent: 'viewport' });
  });

  appTest('appearance', async ({ app }) => {
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await expectPage(app.page, 'appearance', { avatars: true });
    // Each cell keeps its rarity glow (inline --rest-shadow) under the press.
    await expectPagePressed(app.page, 'appearance-pressed', pressKeysIn(TESTIDS.appearanceScreen), {
      avatars: true,
    });
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.raritySelect));
  });

  // The frame grid of an account with every reward unlocked (appearance is read-only for guests):
  // 潮生珊瑚 (a mythic frame reaching the cell's corner) picked, its 已选 badge and the none cell's
  // 已装备 drawn above the art; scrolled, a row cut by the viewport's edge still shows its frames
  // (cells show baked stills, `RewardStill`).
  appTest('appearance frames', async ({ app }) => {
    await app.page.route('**/api/user/stats', async (route) => {
      // The real response with only its unlocks replaced: it keeps the API's status and CORS
      // headers (the API is on another origin than the page).
      const response = await route.fetch();
      const stats: unknown = await response.json();
      if (typeof stats !== 'object' || stats === null) throw new Error('stats is not an object');
      await route.fulfill({ response, json: { ...stats, unlockedItems: ALL_REWARD_IDS } });
    });
    await bindVisualAccount(app.page, 'visual-appearance');
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await app.page.getByTestId(TESTIDS.cosmeticTab('frame')).click();
    await app.page.getByTestId(TESTIDS.appearanceStillCell('coralTide')).click();
    await app.page.mouse.move(0, 0);
    await expectPage(app.page, 'appearance-frames', { avatars: true, extent: 'viewport' });
    await app.page.getByTestId(TESTIDS.appearancePanel).evaluate((panel, scrollPx) => {
      panel.scrollTop = scrollPx;
    }, APPEARANCE_FRAMES_SCROLL_PX);
    await expectPage(app.page, 'appearance-frames-scrolled', { avatars: true, extent: 'viewport' });
  });

  appTest('gacha', async ({ app }) => {
    await gotoWithRetry(app.page, '/gacha');
    await expect(app.page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('卡包');
    await expectPage(app.page, 'gacha');
    // The pool tabs with their pack counts (selected and not), the shard row.
    await expectPagePressed(app.page, 'gacha-pressed', pressKeysIn(TESTIDS.gachaScreen));
  });

  appTest('werewolf encyclopedia', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await expect(app.page.getByTestId(TESTIDS.encyclopediaScreenRoot)).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia');
  });

  // The faction filter is a drop-down on its own row under the segments, one width for every faction.
  appTest('werewolf encyclopedia roles', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    const factions = app.page.getByTestId(TESTIDS.encyclopediaFactionSelect);
    await expect(factions).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-roles');
    await expectSelectFitsEveryOption(factions);
  });

  // The board category filter is a drop-down on its own row, one width for every category.
  appTest('werewolf encyclopedia boards', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('boards')).click();
    const categories = app.page.getByTestId(TESTIDS.boardsGuideCategorySelect);
    await expect(categories).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-boards');
    await expectSelectFitsEveryOption(categories);
  });

  // Avalon's two factions share the werewolf encyclopedia's faction filter: the same drop-down.
  appTest('avalon encyclopedia roles', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/avalon/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    const factions = app.page.getByTestId(TESTIDS.encyclopediaFactionSelect);
    await expect(factions).toBeVisible();
    await expectPage(app.page, 'avalon-encyclopedia-roles');
    await expectSelectFitsEveryOption(factions);
    // Its pick sheet: three rows, plain text.
    await openSelectSheet(factions);
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-avalon-3', { randomText: 'hide', extent: 'viewport' });
  });

  // The room settings dialog is a session game's config form inside PanelDialog
  // (createGameConfigScreen), its reset key on a row of its own.
  appTest('room settings dialog', async ({ app }) => {
    const { page } = app;
    const room = await enterSessionRoom(page, 'avalon');
    await room.openSettings();
    await expect(page.getByTestId(TESTIDS.gameConfigSubmit('avalon'))).toHaveText('保存设置');
    await expectPage(page, 'avalon-room-settings-dialog', { avatars: true });
  });

  // The picker's entry page on an unfolded foldable: the boxes stop at their art's height, centred
  // on their shelves, inside the 600px content width.
  appTest('game picker entry at 720px', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 900 });
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectGameBoxesStandOnShelves(page);
    await expectGameBoxSizesMatchLayout(page);
    await expectPage(page, 'game-picker-entry-720');
  });

  // The guide's picker: its entry boxes count the party tools with the mini games (3 / 10), and its
  // mini shelf holds ten boxes.
  appTest('game picker for the guide', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeGuideButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByTestId(TESTIDS.gamePickerEntryBox('mini'))).toHaveAccessibleName(
      '小游戏，10 款',
    );
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-guide-entry');
    await page.getByTestId(TESTIDS.gamePickerEntryBox('mini')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`))).toHaveCount(
      10,
    );
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-guide-mini');
  });

  appTest(
    'game picker shelves, werewolf board picker, config and 12-seat lobby',
    async ({ app }) => {
      appTest.setTimeout(120_000);
      const { page } = app;
      await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
      await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
      // The Home tap leaves the pointer over the first box; its hover is not the still.
      await page.mouse.move(0, 0);
      await expectGameBoxesStandOnShelves(page);
      await expectGameBoxSizesMatchLayout(page);
      await expectPage(page, 'game-picker-entry');
      // The anonymous sign-in on Home carried on into the room flow, which is its feedback: no toast.
      await expect(page.getByTestId(TESTIDS.toast)).toHaveCount(0);
      // A short viewport can scroll; both boxes must still stand on their own boards.
      await page.setViewportSize({ width: 320, height: 568 });
      await expectGameBoxesStandOnShelves(page);
      await expectGameBoxSizesMatchLayout(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByTestId(TESTIDS.gamePickerEntryBox('mini')).click();
      await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toBeVisible();
      // The box tap leaves the pointer over the shelf; its hover is not the still.
      await page.mouse.move(0, 0);
      await expectGameBoxesStandOnShelves(page);
      await expectPage(page, 'game-picker-mini');
      expect(await shelfColumns(page, 'mini')).toBe(3);
      // A keyboard-focused box shows its whole ring over the board it stands on (a row's first box,
      // whose own slot draws that board).
      const focusedBox = page
        .getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`))
        .nth(3);
      await focusFromKeyboard(page, focusedBox);
      await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toHaveScreenshot(
        'game-picker-mini-focus.png',
      );
      await focusedBox.blur();
      // A narrow phone: three columns would stand the boxes narrower than their least width, so the
      // mini shelf stands two to a row, its last row from the left (GameCabinet.css).
      await page.setViewportSize({ width: 320, height: 568 });
      expect(await shelfColumns(page, 'mini')).toBe(2);
      await expectGameBoxesStandOnShelves(page);
      await expectPage(page, 'game-picker-mini-320');
      // Two to a row, the shelf outgrows a 320×568 screen: a box of the first row scrolled to the
      // top of the document (the alignment Playwright's click retries use) stops below the sticky
      // header, not under it (ScreenHeader.css scroll padding). The scroll must land where it
      // asks, short of the page's end (a later row's scroll reaches the end, the boxes now
      // shorter), or the check would hold for any header.
      await expectScrolledBoxClearsHeader(
        page,
        page.getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`)).nth(0),
      );
      // An enlarged text size (125%, 200%) leaves the shelf as it is: the names are printed in the
      // pictures, and the columns follow the width alone.
      await setRootTextScale(page, 125);
      expect(await shelfColumns(page, 'mini')).toBe(2);
      await expectGameBoxesStandOnShelves(page);
      await setRootTextScale(page, 200);
      expect(await shelfColumns(page, 'mini')).toBe(2);
      await expectGameBoxesStandOnShelves(page);
      await setRootTextScale(page, 100);
      // A screen under 280px (a zoomed page): the mini boxes stand one to a row, each at its share
      // of the shelf, centred.
      await page.setViewportSize({ width: 270, height: 568 });
      expect(await shelfColumns(page, 'mini')).toBe(1);
      await expectGameBoxesStandOnShelves(page);
      await expectGameBoxSizesMatchLayout(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goBack();
      await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
      await page.getByTestId(TESTIDS.gamePickerEntryBox('main')).click();
      await expect(page.getByTestId(TESTIDS.gamePickerTierPage('main'))).toBeVisible();
      await page.mouse.move(0, 0);
      await expectGameBoxesStandOnShelves(page);
      await expectHeroOutranksHalves(page);
      await expectPage(page, 'game-picker-main');
      await expectGameBoxSizesMatchLayout(page);
      // The main shelf at 320×568: two half boxes would stand narrower than their least width, so
      // each stands alone on its row at its share of the shelf, centred and smaller than the hero;
      // an enlarged text size changes nothing.
      await page.setViewportSize({ width: 320, height: 568 });
      expect(await shelfColumns(page, 'main')).toBe(1);
      await expectGameBoxesStandOnShelves(page);
      await expectHeroOutranksHalves(page);
      await expectGameBoxSizesMatchLayout(page);
      await setRootTextScale(page, 125);
      expect(await shelfColumns(page, 'main')).toBe(1);
      await expectGameBoxesStandOnShelves(page);
      await expectHeroOutranksHalves(page);
      await expectPage(page, 'game-picker-main-320-text-125');
      await setRootTextScale(page, 200);
      expect(await shelfColumns(page, 'main')).toBe(1);
      await expectGameBoxesStandOnShelves(page);
      await expectHeroOutranksHalves(page);
      await setRootTextScale(page, 100);
      await page.setViewportSize({ width: 300, height: 568 });
      expect(await shelfColumns(page, 'main')).toBe(1);
      await expectGameBoxesStandOnShelves(page);
      await expectHeroOutranksHalves(page);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goBack();
      await selectGameMode(page, 'werewolf');
      const boardPicker = new BoardPickerPage(page);
      await boardPicker.waitForReady();
      // The game-picker tap leaves the pointer over the first card; its hover is not the still.
      await page.mouse.move(0, 0);
      await expectPage(page, 'werewolf-board-picker');
      await boardPicker.selectDefaultTemplate();
      const config = new ConfigPage(page);
      await config.waitForReady();
      await expectPage(page, 'werewolf-config');
      await config.clickCreate();
      await waitForRoomScreenReady(page, { entry: 'created' });
      const room = new RoomPage(page);
      await room.seatAt(0);
      // Werewolf is the one game whose specs fill seats with bots (e2e rules).
      await room.clickRoomActionAndConfirm(
        TESTIDS.roomFillBotsButton,
        '填充机器人？',
        'room.seat.fillBots',
      );
      await room.expectSeatCount(12);
      await room.expectSeatOccupied(11);
      await expectPage(page, 'werewolf-room-lobby-12', { avatars: true });
    },
  );

  // A step of a panel's flow is pushed in the same sheet (docs/DESIGN.md「浮层」): its back key
  // and title replace the panel's heading, and the panel's footer gives way to the step's.
  appTest('werewolf room settings with the board picker pushed', async ({ app }) => {
    appTest.setTimeout(120_000);
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await config.clickCreate();
    await waitForRoomScreenReady(page, { entry: 'created' });
    await new RoomPage(page).openSettings();
    await config.waitForEditDialog();
    await config.clickTemplatePill();
    await boardPicker.waitForReady();
    await expect(page.getByTestId(TESTIDS.panelSubpageBack)).toBeFocused();
    await movePointerOffSheet(page);
    await expectPage(page, 'werewolf-room-settings-board-picker', { avatars: true });
  });

  // Before the tools start, the room's guide (玩法) stands in the lookup bar, as in every lobby.
  appTest('toolbox room before the tools start', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
    await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
    await new RoomPage(page).waitForReady('created');
    await expect(
      page
        .getByTestId(TESTIDS.roomActionZoneLookups)
        .getByTestId(TESTIDS.roomGuideButton('toolbox')),
    ).toBeVisible();
    await expectPage(page, 'toolbox-room-lobby', { avatars: true });
  });

  // A pushed step's own tabs sit in its tab row under its title, outside the scrolling body.
  appTest('toolbox room settings with the identity setup pushed', async ({ app }) => {
    const { page } = app;
    await openToolboxIdentitySetup(page);
    await movePointerOffSheet(page);
    await expectPage(page, 'toolbox-room-settings-identity-setup', { avatars: true });
    // Any number of identities is one drop-down in the fixed row, one width for every identity.
    const identities = page.getByTestId(TESTIDS.toolboxIdentitySelect);
    const startCount = await selectOptionCount(identities);
    for (let added = 1; added <= TOOLBOX_IDENTITIES_ADDED; added += 1) {
      await page.getByTestId(TESTIDS.toolboxIdentityAddButton).click();
      // A new identity is picked at once and, unnamed, shows as「身份 n」(toolboxIdentityDraft).
      await expect(await selectValueOf(identities)).toHaveText(`身份 ${startCount + added}`);
    }
    expect(await selectOptionCount(identities)).toBe(startCount + TOOLBOX_IDENTITIES_ADDED);
    await expectSelectFitsEveryOption(identities);
    // A name of the longest length ends in an ellipsis inside the row; the field stays on screen.
    await page.getByTestId(TESTIDS.toolboxIdentityNameField).fill(LONGEST_TOOLBOX_IDENTITY_NAME);
    // The shown value holds the whole name; CSS cuts it to an ellipsis.
    await expect(await selectValueOf(identities)).toHaveText(LONGEST_TOOLBOX_IDENTITY_NAME);
    const field = await identities.boundingBox();
    if (field === null) throw new Error('the identity drop-down must be laid out');
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error('the visual project sets a viewport');
    expect(field.x + field.width).toBeLessThanOrEqual(viewport.width);
  });

  // The identity sheet at the most identities: opens on the picked row, wraps a long name.
  appTest('toolbox identity sheet with the most identities', async ({ app }) => {
    appTest.setTimeout(120_000);
    const { page } = app;
    const identities = await fillToolboxIdentitiesToMax(page);
    await expectSheetOpensOnPicked(identities);
    await movePointerOffSheet(page);
    await expectPage(page, 'select-sheet-toolbox-30', { randomText: 'hide', extent: 'viewport' });
    const sheet = await selectSheetOf(identities);
    // The long name wraps inside its row: taller than a one-line row, nothing sideways.
    const rows = await selectRowsOf(identities, sheet);
    const [firstRow] = rows;
    const longRow = rows.at(-1);
    if (firstRow === undefined || longRow === undefined) throw new Error('the sheet lists rows');
    const oneLine = await firstRow.boundingBox();
    const wrapped = await longRow.boundingBox();
    if (oneLine === null || wrapped === null) throw new Error('the rows must be laid out');
    expect(wrapped.height).toBeGreaterThan(oneLine.height);
    await expectNoInlineOverflow(longRow);
    // Closing returns focus to the trigger.
    await closeSelectSheet(sheet);
    await expect(identities).toBeFocused();
  });

  // A draft written deep in a partly open panel holds its close like a form's: 放弃修改？
  appTest('home feedback draft asks before the panel closes', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await page.getByTestId(TESTIDS.homeAnnouncementButton).click();
    await page.getByTestId(TESTIDS.homeAnnouncementTab('feedback')).click();
    await page.getByTestId(TESTIDS.feedbackNewButton).click();
    await page.getByTestId(TESTIDS.feedbackInput).fill('房间里的抽屉往下拖时有点卡');
    await page.getByTestId(TESTIDS.homeAnnouncementCloseButton).click();
    const alert = page.getByTestId(TESTIDS.alertModal);
    await expect(alert.getByTestId(TESTIDS.alertTitle)).toHaveText('放弃修改？');
    await movePointerOffSheet(page);
    await expectPage(page, 'home-feedback-discard-confirm', { avatars: true });
  });
});

/**
 * Lead the page clock is started with before a countdown fixture's capture instant: room
 * entry runs on a flowing clock (pages pace their own work by it), then the clock is paused at
 * the capture instant. Room entry takes well under this; `pauseAt` rejects an instant already
 * passed, so a slower entry fails rather than capturing a different value.
 */
// eslint-disable-next-line no-restricted-syntax -- a page-clock offset (Clock.install time), not a wait: no expect or locator reads it.
const COUNTDOWN_CLOCK_LEAD_MS = 5 * 60_000;

/** Installs the page clock for a countdown fixture; a fixture without one leaves it alone. */
async function installFixtureClock(page: Page, fixture: RoomFixture): Promise<void> {
  if (fixture.countdownCaptureAtMs === null) return;
  await page.clock.install({ time: fixture.countdownCaptureAtMs - COUNTDOWN_CLOCK_LEAD_MS });
  await page.reload();
  await waitForAppReady(page);
}

async function pauseFixtureClock(page: Page, fixture: RoomFixture): Promise<void> {
  if (fixture.countdownCaptureAtMs === null) return;
  await page.clock.pauseAt(fixture.countdownCaptureAtMs);
}

type SessionGameType =
  | 'avalon'
  | 'decrypto'
  | 'drawbluff'
  | 'drawguess'
  | 'fibking'
  | 'pictionary'
  | 'secrethitler'
  | 'spotmatch'
  | 'storyrelay'
  | 'undercover';

/** Create a session-game room with its default config, as its host, through the real flow. */
async function enterSessionRoom(page: Page, gameType: SessionGameType): Promise<RoomPage> {
  await new HomePage(page).clickCreateRoom(gameType);
  const submit = page.getByTestId(TESTIDS.gameConfigSubmit(gameType));
  await expect(submit).toBeVisible();
  await waitForPageChange(page);
  await submit.click();
  const room = new RoomPage(page);
  await room.waitForReady('created');
  // The submit tap leaves the pointer over the room's hand; park it so no card shows its hover lift.
  await page.mouse.move(0, 0);
  return room;
}

/** Finish the real creation share first. A mid-game ballot can otherwise hide the QR dialog. */
async function reenterFixtureRoom(page: Page, fixture: RoomFixture): Promise<void> {
  await serveRoomFixture(page, fixture);
  await page.reload();
  await waitForRoomScreenReady(page, { entry: 'other' });
  await page.mouse.move(0, 0);
}

/** `enterSessionRoom` with the room socket answered by `fixture`, its clock paused if it has one. */
async function enterFixtureRoom(
  page: Page,
  gameType: SessionGameType,
  fixture: RoomFixture,
): Promise<RoomPage> {
  await installFixtureClock(page, fixture);
  const room = await enterSessionRoom(page, gameType);
  await reenterFixtureRoom(page, fixture);
  await pauseFixtureClock(page, fixture);
  return room;
}

/**
 * A non-host viewer's fixture room (`identity.viewerUserId`): another page creates a real room,
 * the page user joins by its code and takes seat 1, then re-enters it with the room socket
 * answered by `fixture` (the route only takes sockets opened after it exists); the clock as in
 * `enterFixtureRoom`.
 */
async function enterFixtureRoomAsSeat1(
  page: Page,
  browser: Browser,
  gameType: SessionGameType,
  fixture: RoomFixture,
): Promise<void> {
  if (fixture.identity.viewerUserId === undefined) {
    throw new Error('[FAIL-FAST] enterFixtureRoomAsSeat1 needs a fixture with a viewerUserId');
  }
  appTest.setTimeout(120_000);
  await installFixtureClock(page, fixture);
  const { pages, contexts } = await createPlayerContexts(browser, 1);
  try {
    const host = pages[0];
    await enterSessionRoom(host, gameType);
    const room = new RoomPage(page);
    await room.joinViaCode(await extractRoomCode(host));
    await room.seatAt(1);
    await reenterFixtureRoom(page, fixture);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
  await pauseFixtureClock(page, fixture);
}

/** Create a 12-seat werewolf room through the real flow, its socket answered by `fixture`. */
async function enterWerewolfFixtureRoom(page: Page, fixture: RoomFixture): Promise<void> {
  await startRoomCreation(page, 'werewolf');
  const boardPicker = new BoardPickerPage(page);
  await boardPicker.waitForReady();
  await boardPicker.selectDefaultTemplate();
  const config = new ConfigPage(page);
  await config.waitForReady();
  await config.clickCreate();
  await waitForRoomScreenReady(page, { entry: 'created' });
  await reenterFixtureRoom(page, fixture);
  await new RoomPage(page).expectSeatCount(12);
}

/** A werewolf room entered mid-night, past the tap that resumes its audio (游戏已恢复). */
async function enterWerewolfNightFixtureRoom(page: Page, fixture: RoomFixture): Promise<void> {
  await enterWerewolfFixtureRoom(page, fixture);
  const resume = page.getByTestId(TESTIDS.alertModal);
  await expect(resume.getByTestId(TESTIDS.alertTitle)).toHaveText('游戏已恢复');
  await resume.getByTestId(TESTIDS.alertButton(0)).click();
  await expect(resume).toBeHidden();
}

test.describe('Visual — fixed-data screens', () => {
  for (const summary of [false, true]) {
    test(`gacha keyboard scroll reaches the last ${summary ? 'summary row' : 'reward'}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await suppressVersionAnnouncement(page);
      await gotoWithRetry(page, `/__bench/gacha-result${summary ? '?summary' : ''}`);
      const results = page.getByTestId(TESTIDS.gachaResults);
      const actions = page.getByTestId(TESTIDS.gachaActions);
      await expect(results).toBeVisible();
      await setRootTextScale(page, 200);
      await expectPageArtDecoded(page, true);
      await expect
        .poll(() => actions.evaluate((el) => el.contains(document.activeElement)))
        .toBe(true);
      await page.keyboard.press('Shift+Tab');
      await expect(results).toBeFocused();
      expect(await results.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await page.keyboard.press('End');
      await expect
        .poll(() => results.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
        .toBeLessThanOrEqual(1);
      const bottom = await results.evaluate((el) => el.getBoundingClientRect().bottom);
      const keys = await actions.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return { top, bottom };
      });
      expect(bottom).toBeLessThanOrEqual(keys.top);
      expect(keys.bottom).toBeLessThanOrEqual(568);
      await page.keyboard.press('Tab');
      expect(await actions.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    });
  }

  test('gacha pack result', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/gacha-result');
    await expect(page.getByTestId(TESTIDS.gachaResultBenchRoot)).toBeAttached();
    await expectPageArtDecoded(page, true);
    await expect(page).toHaveScreenshot('gacha-five-pack.png');
  });
});

/** Whether a press at the centre of `target` lands on it (or inside it): nothing is drawn over it. */
async function takesPressAtCentre(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top !== null && element.contains(top);
  });
}

/**
 * Whether `target` is drawn on top at its centre. A modal layer turns pointer events off on every
 * layer beneath it (`@zag-js/dismissable`), so hit testing falls through a lower layer that is
 * drawn over the target: the press lands while the target is hidden. With pointer events forced
 * on for the measurement, `elementFromPoint` follows paint order alone.
 */
async function drawnOnTopAtCentre(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const probe = document.createElement('style');
    probe.textContent = '* { pointer-events: auto !important; }';
    document.head.append(probe);
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    probe.remove();
    return top !== null && element.contains(top);
  });
}

/**
 * Overlays stack in the order they opened, whatever their placement (AppDialog.css, Ark UI's
 * z-index guide): a confirmation asked from the full-screen role introduction stands over it, and
 * any open overlay covers the assistant bubble until it closes.
 */
/**
 * From the werewolf configuration's role introduction, AI 攻略 asks its confirmation over the
 * introduction, and the assistant then opens over the configuration: the overlay opened last is
 * drawn on top (AppDialog.css), measured by paint order as well as by press, then shot as `shot`.
 */
async function expectAskAiStacksOverIntro(page: Page, shot: string): Promise<void> {
  await enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture());
  const bubble = page.getByTestId(TESTIDS.assistantBubble);
  expect(await takesPressAtCentre(bubble), 'the bubble takes a press over the room').toBe(true);

  await new RoomPage(page).clickRoomAction(TESTIDS.roomConfigurationButton);
  const seer = page.getByTestId(TESTIDS.boardInfoRoleChip('seer'));
  await expect(seer).toBeVisible();
  expect(await drawnOnTopAtCentre(bubble), 'the open configuration covers the bubble').toBe(false);

  await seer.click();
  await expect(page.getByTestId(TESTIDS.roleCardName)).toHaveText('预言家');
  await page.getByTestId(TESTIDS.roleIntroAskAIButton).click();
  const confirmation = page.getByTestId(TESTIDS.alertModal);
  await expect(confirmation.getByTestId(TESTIDS.alertTitle)).toHaveText(
    '让 AI 分析「预言家」的玩法？',
  );
  const confirm = confirmation.getByTestId(TESTIDS.alertButton(1));
  await expect(confirm).toHaveText('确定');
  expect(
    await drawnOnTopAtCentre(confirm),
    'the confirmation is drawn over the role introduction',
  ).toBe(true);
  expect(await takesPressAtCentre(confirm), 'the confirmation takes a press').toBe(true);
  await parkPointer(page);
  await expectPage(page, shot, { avatars: true });

  await confirm.click();
  const assistantWindow = page.getByTestId(TESTIDS.assistantWindow);
  await expect(assistantWindow).toBeVisible();
  await expect(page.getByTestId(TESTIDS.roleCardModal)).toBeHidden();
  expect(
    await drawnOnTopAtCentre(assistantWindow),
    'the assistant opens over the configuration it was asked from',
  ).toBe(true);
}

appTest.describe('Visual — overlay stacking', () => {
  appTest('werewolf configuration, AI 攻略 asks over the role introduction', async ({ app }) => {
    await expectAskAiStacksOverIntro(app.page, 'werewolf-config-intro-ask-ai-confirm');
  });
});

/** The same stack under WebKit (the iPhone WeChat web view's engine), where the bug was seen. */
appTest.describe('Visual — overlay stacking, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest(
    'werewolf configuration, AI 攻略 asks over the role introduction, WebKit',
    async ({ app }) => {
      await expectAskAiStacksOverIntro(
        app.page,
        'werewolf-webkit-iphone-config-intro-ask-ai-confirm',
      );
    },
  );
});

appTest.describe('Visual — fixed-state rooms', () => {
  appTest('werewolf 12-seat night', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, werewolfTwelveSeatNightFixture());
    await expectPage(app.page, 'werewolf-night-12', { avatars: true });
  });

  appTest('werewolf seer choosing', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, werewolfSeerChoosingFixture());
    await expect(app.page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-seer-choosing', { avatars: true });
  });

  appTest('werewolf seer result', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, werewolfSeerResultFixture());
    await expect(app.page.getByTestId(TESTIDS.roomActionZoneAcknowledge)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-seer-result', { avatars: true });
  });

  appTest('werewolf witch', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, werewolfWitchFixture());
    await expect(app.page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-witch', { avatars: true });
  });

  // The witch's second state: a seat tapped, its confirmation asked in place of the potion keys.
  appTest('werewolf witch, seat picked', async ({ app }) => {
    const { page } = app;
    await enterWerewolfNightFixtureRoom(page, werewolfWitchFixture());
    // Poison is the step's only seat action, so it is live on the seats (night-driver.ts).
    const tile = new RoomPage(page).getSeatTile(3);
    await expect(tile).toHaveAttribute('data-inert', 'false');
    await tile.click();
    await expect(page.getByTestId(TESTIDS.roomActionZonePromptTitle)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-night-witch-picked', { avatars: true });
  });

  // The host's closing flow, steps 1 (昨夜信息) and 2 (授权查看复盘, the review still locked).
  for (const step of [1, 2] as const) {
    appTest(`werewolf ended, closing step ${step}`, async ({ app }) => {
      await enterWerewolfFixtureRoom(app.page, werewolfEndedFixture(step));
      await expect(app.page.getByTestId(TESTIDS.roomActionZoneLookups)).toBeVisible();
      await expectPage(app.page, `werewolf-ended-step-${step}`, { avatars: true });
    });
  }

  // 授权查看复盘 on twelve seats in the iPhone 13 visible area (390×664, as the WebKit project): the
  // eleven grantable seats outgrow the decision card, which scrolls them as one column with its
  // keys. Scrolled to its end, the last seat sits wholly above the keys and takes the press.
  appTest('werewolf ended, review access dialog scrolled to its end', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 390, height: 664 });
    await enterWerewolfFixtureRoom(page, werewolfEndedFixture(2));
    await new RoomPage(page).actionZone.getByTestId(TESTIDS.shareReviewButton).click();
    const card = page.getByTestId(TESTIDS.shareReviewModal);
    await expect(card).toBeVisible();
    const overflow = await card.evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(overflow, 'eleven seats outgrow the card at 390×664').toBeGreaterThan(0);
    await card.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const lastSeat = card.getByTestId(anySeatTestId(TESTIDS.shareReviewSeat)).last();
    const seatBox = await lastSeat.boundingBox();
    const confirmBox = await page.getByTestId(TESTIDS.shareReviewConfirmButton).boundingBox();
    if (seatBox === null || confirmBox === null) {
      throw new Error('[FAIL-FAST] The last seat or the confirm key is not rendered');
    }
    expect(seatBox.y + seatBox.height).toBeLessThanOrEqual(confirmBox.y);
    expect(await takesPressAtCentre(lastSeat), 'the last seat takes a press at its centre').toBe(
      true,
    );
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-ended-review-access-end', { avatars: true });
  });

  // The fullest lookup bar, five cells (身份, 昨夜信息, 警长详情, 复盘, 本局配置): icon over label at
  // 390 and 360, icon beside label on an unfolded foldable (720).
  for (const width of [390, 360, 720] as const) {
    appTest(`werewolf ended with a sheriff at ${width}px`, async ({ app }) => {
      if (width !== 390) await app.page.setViewportSize({ width, height: 780 });
      await enterWerewolfFixtureRoom(app.page, werewolfSheriffEndedFixture());
      const lookups = app.page.getByTestId(TESTIDS.roomActionZoneLookups);
      for (const cell of [
        TESTIDS.roomViewIdentityButton,
        TESTIDS.lastNightInfoButton,
        TESTIDS.sheriffDetailsButton,
        TESTIDS.roomReviewOpenButton,
        TESTIDS.roomConfigurationButton,
      ]) {
        await expect(lookups.getByTestId(cell)).toBeVisible();
      }
      await expectPage(app.page, `werewolf-ended-sheriff-${width}`, { avatars: true });
    });
  }

  // The host's own moves under the first vote: 自爆结束竞选 is a danger key of the action zone (the
  // host task's move), never a menu row; this is where the host meets it.
  appTest('werewolf sheriff first vote, the host moves', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
    await expect(
      new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffSelfDestructButton),
    ).toBeVisible();
    await expectWholeTermsUnbroken(page);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-sheriff-vote-host', { avatars: true });
    // The action zone's tiers held: awaited (选择投票), emphasized (查看昨夜信息), the locked
    // secondary (授权查看复盘), the irrevocable red outline (自爆结束竞选) and the lookup bar.
    await expectPagePressed(
      page,
      'werewolf-sheriff-vote-host-pressed',
      pressKeysIn(TESTIDS.roomActionZone),
      { avatars: true },
    );
  });

  appTest('werewolf sheriff vote dialog', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
    await new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton).click();
    await expect(page.getByTestId(TESTIDS.sheriffVoteDialog)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-sheriff-vote-dialog', { avatars: true });
  });

  // The notepad dialog: its AI analysis and clear keys share one footer row of equal-width md keys.
  appTest('werewolf notepad dialog', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, werewolfMaskedManSheriffDayFixture());
    await new RoomPage(page).clickRoomAction(TESTIDS.werewolfNotepadButton);
    await expect(page.getByTestId(TESTIDS.werewolfNotepadVoteNotes)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-notepad-dialog', { avatars: true });
  });

  // The masked man's 查看负伤状态 through the day: tonal in the upper tier beside the election's
  // 报名上警 (用户 2026-12-05 19:46/20:00).
  appTest('werewolf day, personal view during the sheriff election', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfMaskedManSheriffDayFixture());
    const zone = new RoomPage(app.page).actionZone;
    await expect(zone.getByTestId(TESTIDS.personalDaytimeViewButton('maskedMan'))).toBeVisible();
    await expect(zone.getByTestId(TESTIDS.sheriffRegisterButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-day-sheriff-personal-view', { avatars: true });
  });

  // The masked man's 查看负伤状态 once ended: a secondary key of the upper tier (用户 2026-12-05).
  appTest('werewolf ended, personal view', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfMaskedManEndedFixture());
    await expect(
      new RoomPage(app.page).actionZone.getByTestId(TESTIDS.personalDaytimeViewButton('maskedMan')),
    ).toBeVisible();
    await expectPage(app.page, 'werewolf-ended-personal-view', { avatars: true });
    // An available secondary of the upper tier (查看负伤状态) held, with the lookup bar.
    await expectPagePressed(
      app.page,
      'werewolf-ended-personal-view-pressed',
      pressKeysIn(TESTIDS.roomActionZone),
      { avatars: true },
    );
  });

  appTest('werewolf ended', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.roomReviewOpenButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-ended', { avatars: true });
  });

  // Two secondary keys share a 360px row at equal widths, each label on one line.
  appTest('werewolf ended at 360px', async ({ app }) => {
    await app.page.setViewportSize({ width: 360, height: 780 });
    await enterWerewolfFixtureRoom(app.page, werewolfEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.roomReviewOpenButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-ended-360', { avatars: true });
  });

  appTest('avalon room', async ({ app }) => {
    await enterFixtureRoom(app.page, 'avalon', avalonNominationFixture());
    await expectPage(app.page, 'avalon-room', { avatars: true });
  });

  appTest('avalon review', async ({ app }) => {
    const room = await enterFixtureRoom(app.page, 'avalon', avalonEndedFixture());
    await expectPage(app.page, 'avalon-ended', { avatars: true });
    await room.clickRoomAction(TESTIDS.roomReviewOpenButton);
    await expect(app.page.getByTestId(TESTIDS.roomReviewDialog)).toContainText('坏人获胜');
    await expectPage(app.page, 'avalon-review', { avatars: true });
  });

  appTest('avalon early strike, picking', async ({ app }) => {
    const room = await enterFixtureRoom(app.page, 'avalon', avalonAssassinFixture());
    await room.clickRoomAction(TESTIDS.avalonEarlyStrike);
    await expect(app.page.getByTestId(TESTIDS.roomActionZoneCancel)).toBeVisible();
    await app.page.mouse.move(0, 0);
    await expectPage(app.page, 'avalon-early-strike', { avatars: true });
  });

  // The president's directed power picks its target straight on the seats (no key opens it).
  appTest('secrethitler president picks a target', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', secrethitlerExecutiveFixture());
    await expect(app.page.getByTestId(TESTIDS.roomActionZone)).toBeVisible();
    await expectPage(app.page, 'secrethitler-executive', { avatars: true });
  });

  appTest('secrethitler vote dialog', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', secrethitlerVotingFixture());
    await expect(app.page.getByTestId(TESTIDS.secrethitlerVoteYes)).toBeVisible();
    await expectPage(app.page, 'secrethitler-vote-dialog', { avatars: true });
  });

  appTest('secrethitler legislative dialog', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', secrethitlerLegislativeFixture());
    await expect(app.page.getByTestId(TESTIDS.secrethitlerActionModal)).toBeVisible();
    await expectPage(app.page, 'secrethitler-legislative-dialog', { avatars: true });
  });

  appTest('secrethitler policy peek dialog', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'secrethitler', secrethitlerPolicyPeekFixture());
    await page.getByTestId(TESTIDS.secrethitlerGameAction).click();
    const view = page.getByTestId(TESTIDS.roomActionZoneConfirm);
    await expect(view).toHaveText('查看');
    // The zone's confirm key ignores presses until it arms (e2e/helpers/README.md, undercover.spec.ts).
    await expect(view).toHaveAttribute('data-armed', 'true');
    await view.click();
    await expect(page.getByTestId(TESTIDS.secrethitlerPolicyPeekModal)).toBeVisible();
    await expectPage(page, 'secrethitler-peek-dialog', { avatars: true });
  });

  appTest('drawguess answering', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', drawGuessAnsweringFixture());
    await expectPage(app.page, 'drawguess-answering', { avatars: true });
  });

  // The host has sent the drawer a flower: the small sent key keeps its colour, the others lie flat.
  appTest('drawguess answering, reacted', async ({ app }) => {
    await enterFixtureRoom(
      app.page,
      'drawguess',
      drawGuessAnsweringFixture({ hostReaction: 'flower' }),
    );
    await expectPage(app.page, 'drawguess-answering-reacted', { avatars: true });
  });

  // The shared ranking in its rooms: this round's board, the final rankings.
  appTest('drawguess round end', async ({ app }) => {
    await serveDrawings(app.page, 'drawguess');
    await enterFixtureRoom(app.page, 'drawguess', drawGuessRoundEndFixture());
    // The thumbnail turns into the stored drawing (and gains its fullscreen key) once it loads.
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end', { avatars: true });
  });

  // The host has sent the drawer a flower: the sent key keeps its colour, the other two lie flat.
  appTest('drawguess round end, reacted', async ({ app }) => {
    await serveDrawings(app.page, 'drawguess');
    await enterFixtureRoom(
      app.page,
      'drawguess',
      drawGuessRoundEndFixture({ hostReaction: 'flower' }),
    );
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end-reacted', { avatars: true });
  });

  // The drawer, who cannot react to their own drawing: all three keys lie flat.
  appTest('drawguess round end, drawer', async ({ app, browser }) => {
    await serveDrawings(app.page, 'drawguess');
    await enterFixtureRoomAsSeat1(
      app.page,
      browser,
      'drawguess',
      drawGuessRoundEndFixture({ viewer: 'drawer' }),
    );
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end-drawer', { avatars: true });
  });

  appTest('drawguess ended', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', drawGuessEndedFixture());
    await expectPage(app.page, 'drawguess-ended', { avatars: true });
  });

  appTest('spotmatch ended', async ({ app }) => {
    await enterFixtureRoom(app.page, 'spotmatch', spotmatchEndedFixture());
    await expectPage(app.page, 'spotmatch-ended', { avatars: true });
  });
});

/** Whether a fold's summary (`Disclosure`) stands open: its parent details carries the state. */
function isFoldOpen(summary: Locator): Promise<boolean> {
  return summary.evaluate((element) => element.parentElement?.hasAttribute('open') === true);
}

// A game key's press (docs/DESIGN.md「按下」): Spotmatch's symbol sinks inside its own position
// translate instead of scaling. The sink shows only with motion allowed.
appTest.describe('Visual — game keys pressed', () => {
  appTest.use({ reducedMotion: 'no-preference' });

  appTest('spotmatch symbol pressed', async ({ app }) => {
    const { page } = app;
    const fixture = spotmatchPlayingFixture();
    await enterFixtureRoom(page, 'spotmatch', fixture);
    const symbol = page
      .getByTestId(TESTIDS.spotmatchOwnCard)
      .getByTestId(TESTIDS.spotmatchSymbol(fixture.ownOnlySymbolId));
    await symbol.hover();
    await page.mouse.down();
    // Held to the end: a release would send a claim the fixture room does not take.
    await expectPage(page, 'spotmatch-symbol-pressed', { avatars: true });
  });
});

/**
 * Press keys outside the gallery, held where they are used (`holdPressed`, the gallery's own
 * hold): each key family whose content or colour the gallery cannot show — call-site art, team
 * colours, inline rarity glows, aria-disabled and disabled-fieldset keys. Pages already captured
 * at rest elsewhere add their pressed capture to that test.
 */
appTest.describe('Visual — keys pressed at their call sites', () => {
  appTest('home cards pressed', async ({ app }) => {
    const { page } = app;
    await expect(page.getByTestId(TESTIDS.homeCreateRoomButton)).toBeEnabled();
    await expectPinnedHomeHero(page);
    await expectPagePressed(page, 'home-pressed', pressKeysIn(TESTIDS.homeScreenRoot), {
      avatars: true,
    });
  });

  appTest('game picker boxes pressed', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'game-picker-entry-pressed',
      `[data-press][data-testid="${TESTIDS.gamePickerEntryBox('main')}"]`,
    );
    await page.getByTestId(TESTIDS.gamePickerEntryBox('main')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('main'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'game-picker-main-pressed',
      `[data-press][data-testid="${TESTIDS.gameModePickerOption('werewolf')}"]`,
    );
  });

  // The role cards with their faction tags (狼人, 神职): captured card by card, as the list is
  // longer than any window. Their skill tags (key colour on its 12% tint, 10px) miss AA at rest
  // on main (3.07–4.36), on the card face the press leaves unchanged: left out of the check.
  appTest('werewolf encyclopedia role cards pressed', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/werewolf/guide?initialTab=roles');
    const wolf = page.getByTestId(TESTIDS.encyclopediaRoleItem('wolf'));
    const seer = page.getByTestId(TESTIDS.encyclopediaRoleItem('seer'));
    await expect(wolf).toBeVisible();
    const keys = pressKeysOf(TESTIDS.encyclopediaRoleItem, 'wolf');
    await holdPressed(page, keys);
    await expect(wolf).toHaveScreenshot('werewolf-encyclopedia-role-wolf-pressed.png');
    await expect(seer).toHaveScreenshot('werewolf-encyclopedia-role-seer-pressed.png');
    await expectHeldKeysReadable(page, keys, '.encyclopedia-tag');
  });

  // The announcement tabs, the current one (更新日志) and another (意见反馈): captured tab by
  // tab, as the current tab lists the release notes, which change with every release.
  appTest('announcement tabs pressed', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await page.getByTestId(TESTIDS.homeAnnouncementButton).click();
    const changelogTab = page.getByTestId(TESTIDS.homeAnnouncementTab('changelog'));
    const feedbackTab = page.getByTestId(TESTIDS.homeAnnouncementTab('feedback'));
    await expect(changelogTab).toHaveAttribute('aria-selected', 'true');
    await feedbackTab.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    const keys = pressKeysOf(TESTIDS.homeAnnouncementTab, 'feedback');
    await holdPressed(page, keys);
    await expect(changelogTab).toHaveScreenshot('announcement-tab-current-pressed.png');
    await expect(feedbackTab).toHaveScreenshot('announcement-tab-other-pressed.png');
    await expectHeldKeysReadable(page, keys);
  });

  // Background music off: the track rows sit in a disabled fieldset and take no press.
  appTest('music settings, tracks disabled, pressed', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/settings/music');
    const bgm = page.getByTestId(TESTIDS.musicBgmSwitch);
    await expect(bgm).toBeChecked();
    await bgm.click();
    await expect(bgm).not.toBeChecked();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'music-bgm-off-pressed',
      pressKeysOf(TESTIDS.musicBgmTrack, 'track'),
    );
  });

  // The treasure master's card picker: an available card and the unavailable wolf card
  // (aria-disabled, which still takes the press, #571).
  appTest('werewolf card picker with an unavailable card, pressed', async ({ app }) => {
    const { page } = app;
    await enterWerewolfNightFixtureRoom(page, werewolfTreasureMasterFixture());
    await new RoomPage(page).actionZone
      .getByTestId(TESTIDS.stepInteractionButton('treasureMasterChoose'))
      .click();
    await expect(page.getByTestId(TESTIDS.stepCardPicker)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'werewolf-card-picker-pressed',
      pressKeysIn(TESTIDS.stepCardPicker),
      { avatars: true },
    );
  });

  appTest('pictionary drawing to guess, pressed', async ({ app }) => {
    const { page } = app;
    await serveDrawings(page, 'pictionary');
    await enterFixtureRoom(page, 'pictionary', pictionaryGuessStepFixture());
    await expect(page.getByTestId(TESTIDS.pictionaryDrawingImage)).toBeVisible();
    const keys = `[data-press][data-testid="${TESTIDS.pictionaryDrawingImageButton}"]`;
    await holdPressed(page, keys);
    await expectPage(page, 'pictionary-drawing-pressed', { avatars: true });
    // Captured on the paused countdown; axe needs the clock running.
    await page.clock.resume();
    await expectHeldKeysReadable(page, keys);
  });

  // The number keys and clue cells in each team's colour: the host's own (blue) code, then the
  // other team's (purple) to intercept.
  for (const kind of ['decode', 'intercept'] as const) {
    appTest(`decrypto ${kind} keys pressed`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'decrypto', decryptoGuessFixture(kind));
      await expect(page.getByTestId(TESTIDS.decryptoSubmitGuess(kind))).toBeVisible();
      await expectPagePressed(
        page,
        `decrypto-${kind}-keys-pressed`,
        [
          pressKeysOf(TESTIDS.decryptoNumberOption, 1),
          pressKeysOf((index: number) => TESTIDS.decryptoGuessDigit(kind, index), 0),
        ].join(', '),
        { avatars: true },
      );
    });
  }

  // The host's tiebreak judgement rows (判对/判错 marks, the judged team's numbers), for each team.
  for (const turn of ['first', 'second'] as const) {
    appTest(`decrypto tiebreak judgement, ${turn} team, pressed`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'decrypto', decryptoTiebreakJudgeFixture(turn));
      await expect(page.getByTestId(TESTIDS.decryptoSubmitJudgement)).toBeVisible();
      await expectPagePressed(
        page,
        `decrypto-tiebreak-judge-${turn}-pressed`,
        pressKeysOf(TESTIDS.decryptoJudgement, 0),
        { avatars: true },
      );
    });
  }
});

/** 画里有话's stage screens at 390px, from engine-played fixtures (see `drawbluffScreenFixture`). */
appTest.describe('Visual — drawbluff stages', () => {
  const screens: readonly {
    readonly screen: DrawbluffScreen;
    readonly ready: string;
    readonly drawings: number;
  }[] = [
    { screen: 'lobby', ready: TESTIDS.roomGameSummaryTitle, drawings: 0 },
    { screen: 'dealing', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'deal-failed', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'word-select', ready: TESTIDS.drawbluffWordSelectTask, drawings: 0 },
    { screen: 'word-select-spectator', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'word-chosen', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'drawing', ready: TESTIDS.drawbluffDrawingTask, drawings: 0 },
    { screen: 'drawn', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'answer', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'answer-submitted', ready: TESTIDS.drawbluffAnswerSubmitted, drawings: 1 },
    { screen: 'answer-artist', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'answer-spectator', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'vote-long', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-15', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-artist', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-spectator', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'reveal-host', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-player', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-15', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-long', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'ended', ready: TESTIDS.drawbluffEnded, drawings: 0 },
  ];

  /**
   * Enters `screen`'s fixture room, its drawing served and decoded; a non-host viewer's screen
   * through `enterFixtureRoomAsSeat1`.
   */
  async function enterDrawbluffScreen(
    page: Page,
    browser: Browser,
    screen: DrawbluffScreen,
    ready: string,
    drawings: number,
  ): Promise<void> {
    const fixture = drawbluffScreenFixture(screen);
    await serveDrawings(page, 'drawbluff');
    if (fixture.identity.viewerUserId === undefined) {
      await enterFixtureRoom(page, 'drawbluff', fixture);
    } else {
      await enterFixtureRoomAsSeat1(page, browser, 'drawbluff', fixture);
    }
    await expect(page.getByTestId(ready)).toBeVisible();
    await expect(page.getByTestId(TESTIDS.drawbluffPictureImage)).toHaveCount(drawings);
    for (const image of await page.getByTestId(TESTIDS.drawbluffPictureImage).all()) {
      await expect
        .poll(() =>
          image.evaluate(
            (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
  }

  for (const { screen, ready, drawings } of screens) {
    appTest(`drawbluff ${screen}`, async ({ app, browser }) => {
      await enterDrawbluffScreen(app.page, browser, screen, ready, drawings);
      await expectPage(app.page, `drawbluff-${screen}`, { avatars: true });
      if (screen === 'answer-submitted') {
        await app.page.getByTestId(TESTIDS.drawbluffAnswerEdit).click();
        await expect(app.page.getByTestId(TESTIDS.drawbluffAnswerInput)).toHaveValue(
          '一只在跳绳的猫',
        );
        await expect(app.page.getByTestId(TESTIDS.drawbluffAnswerSubmit)).toHaveText('完成编辑');
      }
    });
  }

  // Six players, a choice picked and not yet confirmed.
  appTest('drawbluff vote, picked', async ({ app, browser }) => {
    const { page } = app;
    await enterDrawbluffScreen(page, browser, 'vote', TESTIDS.drawbluffVoteTask, 1);
    const choice = page.getByTestId(TESTIDS.drawbluffVoteChoice).filter({ hasText: /^假答案3$/ });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(0, 0);
    await expectPage(page, 'drawbluff-vote', { avatars: true });
  });

  // The room refuses the answer as a duplicate: the error stands above the field.
  appTest('drawbluff answer, duplicate', async ({ app, browser }) => {
    const { page } = app;
    await enterDrawbluffScreen(page, browser, 'answer-duplicate', TESTIDS.drawbluffAnswerTask, 1);
    await page.getByTestId(TESTIDS.drawbluffAnswerInput).fill('一只在跳绳的猫');
    await page.getByTestId(TESTIDS.drawbluffAnswerSubmit).click();
    await expect(page.getByTestId(TESTIDS.drawbluffAnswerError)).toHaveText('答案重复，请换一个');
    await page.mouse.move(0, 0);
    await expectPage(page, 'drawbluff-answer-duplicate', { avatars: true });
  });

  // The drawing fails to load: the frame holds the failure and its retry key.
  appTest('drawbluff answer, drawing failed', async ({ app }) => {
    const { page } = app;
    await serveDrawings(page, 'drawbluff', { failed: true });
    await enterFixtureRoom(page, 'drawbluff', drawbluffScreenFixture('answer'));
    await expect(page.getByTestId(TESTIDS.drawbluffPictureRetry)).toHaveText('重试');
    await expectPage(page, 'drawbluff-answer-drawing-failed', { avatars: true });
  });

  // The roster sheet while answers are written: grouped, the artist without a status word.
  appTest('drawbluff roster sheet', async ({ app, browser }) => {
    const { page } = app;
    await enterDrawbluffScreen(page, browser, 'answer', TESTIDS.drawbluffAnswerTask, 1);
    await page.getByTestId(TESTIDS.roomStageRosterChip).click();
    await expect(page.getByTestId(TESTIDS.roomStageRosterSheet)).toBeVisible();
    await expectPage(page, 'drawbluff-roster-sheet', { avatars: true });
  });
});

/** The relay games' stage screens at 390px, the host's view, from engine-played fixtures. */
appTest.describe('Visual — relay stages', () => {
  const pictionaryScreens = [
    { screen: 'prompt', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: true },
    { screen: 'prompt-ready', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: false },
    { screen: 'draw', ready: TESTIDS.pictionaryDrawingCanvas, drawings: 0, randomInput: false },
    { screen: 'guess', ready: TESTIDS.pictionaryTextInput, drawings: 1, randomInput: false },
    { screen: 'guess-missed', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: true },
    { screen: 'transition', ready: TESTIDS.pictionaryStageFrame, drawings: 0, randomInput: false },
    {
      screen: 'transition-last',
      ready: TESTIDS.pictionaryStageFrame,
      drawings: 0,
      randomInput: false,
    },
    { screen: 'gallery', ready: TESTIDS.pictionaryGalleryAlbum, drawings: 1, randomInput: false },
    { screen: 'ended', ready: TESTIDS.pictionaryGalleryAlbum, drawings: 2, randomInput: false },
  ] as const;
  for (const { screen, ready, drawings, randomInput } of pictionaryScreens) {
    appTest(`pictionary ${screen}`, async ({ app }) => {
      const { page } = app;
      await serveDrawings(page, 'pictionary');
      await enterFixtureRoom(page, 'pictionary', pictionaryScreenFixture(screen));
      await expect(page.getByTestId(ready)).toBeVisible();
      await expect(page.getByTestId(TESTIDS.pictionaryDrawingImage)).toHaveCount(drawings);
      await expectDrawingsDecoded(page);
      await expectPage(page, `pictionary-${screen}`, {
        avatars: true,
        // The opening and free-choice prompts draw their placeholder example at random.
        mask: randomInput ? [page.getByTestId(TESTIDS.pictionaryTextInput)] : [],
      });
    });
  }

  const storyRelayScreens = [
    { screen: 'write-open', ready: TESTIDS.storyRelayEditor },
    { screen: 'write-ending', ready: TESTIDS.storyRelayEditor },
    { screen: 'write-ready', ready: TESTIDS.storyRelayReady },
    { screen: 'countdown', ready: TESTIDS.storyRelayStage },
    { screen: 'transition', ready: TESTIDS.storyRelayStage },
    { screen: 'transition-last', ready: TESTIDS.storyRelayStage },
    { screen: 'gallery', ready: TESTIDS.storyRelayGallery },
    { screen: 'ended', ready: TESTIDS.storyRelayGallery },
  ] as const;
  for (const { screen, ready } of storyRelayScreens) {
    appTest(`storyrelay ${screen}`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'storyrelay', storyRelayScreenFixture(screen));
      await expect(page.getByTestId(ready)).toBeVisible();
      await expectPage(page, `storyrelay-${screen}`, { avatars: true });
    });
  }
});

/**
 * Folds where they are used, at 390px: the panel folds of game stages and panels (状态词 right after
 * the label), the link fold at a card's foot (a chevron after the label), the header folds of cards and their exclusive groups.
 */
appTest.describe('Visual — folds at their call sites', () => {
  appTest('decrypto clue check, folded, pressed and opened', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'decrypto', decryptoRoundResultFixture());
    const summary = page.getByTestId(TESTIDS.disclosureSummary).first();
    await expect(summary).toContainText('看每条线索对错');
    await expectPage(page, 'decrypto-clue-check-folded', { avatars: true });
    await summary.hover();
    await page.mouse.down();
    await expectPage(page, 'decrypto-clue-check-pressed', { avatars: true });
    await page.mouse.up();
    await expect.poll(() => isFoldOpen(summary)).toBe(true);
    await page.mouse.move(0, 0);
    await expectPage(page, 'decrypto-clue-check-opened', { avatars: true });
  });

  appTest('story relay previous passage, opened and folded with its tail', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'storyrelay', storyRelaySecondStepFixture());
    const summary = page.getByTestId(TESTIDS.disclosureSummary).first();
    await expect(summary).toContainText('上一段');
    await expect.poll(() => isFoldOpen(summary)).toBe(true);
    await expectPage(page, 'storyrelay-previous-opened', { avatars: true });
    await summary.click();
    await expect.poll(() => isFoldOpen(summary)).toBe(false);
    await page.mouse.move(0, 0);
    await expectPage(page, 'storyrelay-previous-folded', { avatars: true });
  });

  appTest('avalon stats in the player profile, folded and opened', async ({ app }) => {
    const { page } = app;
    // Fixed stats in place of the signed-in user's real (empty) record.
    await page.route(/\/api\/games\/avalon\/users\/[^/]+\/stats$/, (route) =>
      route.fulfill({
        json: {
          gameType: 'avalon',
          gamesPlayed: 12,
          roles: [
            { role: 'merlin', gamesPlayed: 3, wins: 2 },
            { role: 'loyalServant', gamesPlayed: 5, wins: 3 },
            { role: 'assassin', gamesPlayed: 4, wins: 1 },
          ],
        },
      }),
    );
    // A seat opens its player's profile only in the lobby: take a seat in a real lobby, open it.
    await new HomePage(page).clickCreateRoom('avalon');
    await page.getByTestId(TESTIDS.gameConfigSubmit('avalon')).click();
    const room = new RoomPage(page);
    await room.waitForReady('created');
    await room.seatAt(0);
    await room.getSeatTile(0).click();
    const card = page.getByTestId(TESTIDS.playerProfileCard);
    await expect(card).toBeVisible();
    const summary = card.getByTestId(TESTIDS.disclosureSummary);
    await expect(summary).toContainText('各身份胜率');
    await page.mouse.move(0, 0);
    await expectPage(page, 'avalon-stats-folded', { avatars: true });
    // The history entry, a text link at the stats heading's end, held down.
    await expectPagePressed(
      page,
      'avalon-stats-history-pressed',
      `[data-press][data-testid="${TESTIDS.playerProfileHistoryButton}"]`,
      { avatars: true },
    );
    await page.mouse.move(0, 0);
    await summary.click();
    await expect.poll(() => isFoldOpen(summary)).toBe(true);
    await page.mouse.move(0, 0);
    await expectPage(page, 'avalon-stats-opened', { avatars: true });
  });

  appTest('avalon record, a rejected proposal folded and opened', async ({ app }) => {
    const { page } = app;
    const room = await enterFixtureRoom(page, 'avalon', avalonRejectedProposalFixture());
    await room.clickRoomAction(TESTIDS.avalonHistoryButton);
    await expect(page.getByTestId(TESTIDS.avalonHistoryOverlay)).toBeVisible();
    const head = page.getByTestId(TESTIDS.avalonHistoryProposalToggle(2, 1));
    await expect(head).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'avalon-record-rejected-folded', { avatars: true });
    await head.click();
    await expect.poll(() => isFoldOpen(head)).toBe(true);
    // The record is a partly open sheet: bring the opened fold (its details element) into its body.
    await head.evaluate((summary) => {
      const fold = summary.parentElement;
      if (fold === null) throw new Error('[FAIL-FAST] The proposal fold has no details element');
      fold.scrollIntoView({ block: 'nearest' });
    });
    await page.mouse.move(0, 0);
    await expectPage(page, 'avalon-record-rejected-opened', { avatars: true });
  });

  appTest('werewolf board picker, one card open at a time', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    const first = page.getByTestId(TESTIDS.boardCardHeader('预女猎白'));
    const second = page.getByTestId(TESTIDS.boardCardHeader('狼王守卫'));
    await first.click();
    await expect.poll(() => isFoldOpen(first)).toBe(true);
    await second.click();
    await expect.poll(() => isFoldOpen(second)).toBe(true);
    // The list keeps one card open: opening the second closed the first.
    await expect.poll(() => isFoldOpen(first)).toBe(false);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-picker-card-open');
  });

  appTest('werewolf board picker, every category, the open card kept', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    const classicCard = page.getByTestId(TESTIDS.boardCardHeader('预女猎白'));
    await classicCard.click();
    await expect.poll(() => isFoldOpen(classicCard)).toBe(true);
    // Folded cards name the key roles on one row with 「+N」 for the rest (boards of six special
    // roles or more sit under 特色 and 第三方).
    for (const category of ['advanced', 'special', 'thirdParty']) {
      await page.getByTestId(TESTIDS.boardPickerCategoryTab(category)).click();
      await page.mouse.move(0, 0);
      await expectPage(page, `werewolf-board-picker-${category}`);
    }
    // The open card outlives the tab switch that unmounted it.
    await page.getByTestId(TESTIDS.boardPickerCategoryTab('classic')).click();
    await expect.poll(() => isFoldOpen(classicCard)).toBe(true);
  });

  appTest('werewolf board suggestions, the first open, then the second', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, werewolfNominationFixture());
    await new RoomPage(page).clickRoomAction(TESTIDS.boardNominationListButton);
    const first = page.getByTestId(TESTIDS.boardNominationCardHeader('u1'));
    const second = page.getByTestId(TESTIDS.boardNominationCardHeader('u2'));
    await expect.poll(() => isFoldOpen(first)).toBe(true);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-suggestions', { avatars: true });
    await second.click();
    await expect.poll(() => isFoldOpen(second)).toBe(true);
    await expect.poll(() => isFoldOpen(first)).toBe(false);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-suggestions-second', { avatars: true });
  });
});

/** The rules at a foldable's unfolded width (about 700px), the widest the app is laid out for. */
/** The phone height the Decrypto stage is designed in (the samples' 390×664). */
const DECRYPTO_STAGE_VIEWPORT = { width: 390, height: 664 } as const;

/** A Decrypto fixture room at 390×664, the stage at rest under a parked pointer. */
async function enterDecryptoStage(page: Page, fixture: RoomFixture): Promise<void> {
  await page.setViewportSize(DECRYPTO_STAGE_VIEWPORT);
  await enterFixtureRoom(page, 'decrypto', fixture);
  await expect(page.getByTestId(TESTIDS.decryptoStage)).toBeVisible();
  await parkPointer(page);
}

/**
 * The past-clue board is the stage's one scroller: the stage body does not overflow and the
 * board is its direct child; with `scrolls`, the board itself overflows (its lists scroll inside
 * it). Reads the body as the board's parent element by its `decrypto-stage-body` class, a
 * measurement exception to the test-ID rule (e2e/AGENTS.md).
 */
async function expectBoardIsTheScroller(
  page: Page,
  team: 'blue' | 'purple',
  { scrolls }: { readonly scrolls: boolean },
): Promise<void> {
  const layout = await page.getByTestId(TESTIDS.decryptoNoteBoard(team)).evaluate((board) => {
    const body = board.parentElement;
    if (body === null) throw new Error('[FAIL-FAST] Decrypto board has no parent');
    return {
      isBodyChild: body.classList.contains('decrypto-stage-body'),
      bodyOverflow: body.scrollHeight - body.clientHeight,
      boardOverflow: board.scrollHeight - board.clientHeight,
    };
  });
  expect(layout.isBodyChild, 'the board is a direct child of the stage body').toBe(true);
  expect(layout.bodyOverflow, 'the stage body does not overflow').toBeLessThanOrEqual(0);
  if (scrolls) expect(layout.boardOverflow, 'the board scrolls inside itself').toBeGreaterThan(0);
}

/**
 * Each number key fills its head slot (Pressable `fill`); scrolled to its end, the board keeps
 * its first head pinned at its top. Reads each key's slot as its `.decrypto-note-head-slot`
 * ancestor, a measurement exception to the test-ID rule (e2e/AGENTS.md). Leaves the board at its
 * start.
 */
async function expectBoardKeysFillAndPin(page: Page): Promise<void> {
  for (const number of [1, 2, 3, 4]) {
    const heights = await page.getByTestId(TESTIDS.decryptoNumberOption(number)).evaluate((key) => {
      const slot = key.closest('.decrypto-note-head-slot');
      if (slot === null) throw new Error('[FAIL-FAST] Decrypto number key outside its slot');
      return {
        key: key.getBoundingClientRect().height,
        slot: slot.getBoundingClientRect().height,
      };
    });
    expect(heights.key, `number key ${number} fills its slot`).toBe(heights.slot);
  }
  const board = page.getByTestId(TESTIDS.decryptoNoteBoard('blue'));
  const offset = await board.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    const head = element.querySelector('.decrypto-note-head-slot');
    if (head === null) throw new Error('[FAIL-FAST] Decrypto board has no head');
    const result = head.getBoundingClientRect().top - element.getBoundingClientRect().top;
    element.scrollTop = 0;
    return result;
  });
  expect(offset, 'the first head stays pinned at the board top').toBe(0);
}

/**
 * Asserts a pressed number key paints its team's pressed fill (the key's own `--team-press-fill`,
 * resolved through a probe element and removed after reading, so both sides are the browser's
 * resolved colour) and a used key is dashed without a shadow: the state rules win over the key's
 * base rule.
 */
async function expectBoardKeyStates(
  page: Page,
  { pressed, used }: { readonly pressed: number; readonly used: number },
): Promise<void> {
  const face = (number: number) =>
    page.getByTestId(TESTIDS.decryptoNumberOption(number)).evaluate((key) => {
      const element = key.querySelector('.decrypto-key');
      if (element === null) throw new Error('[FAIL-FAST] Decrypto number key has no face');
      const style = getComputedStyle(element);
      const teamPressFill = style.getPropertyValue('--team-press-fill').trim();
      if (teamPressFill === '')
        throw new Error('[FAIL-FAST] Decrypto number key has no team press fill');
      const probe = document.createElement('div');
      probe.style.background = teamPressFill;
      document.body.append(probe);
      const pressedFill = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        background: style.backgroundColor,
        borderTopStyle: style.borderTopStyle,
        boxShadow: style.boxShadow,
        pressedFill,
      };
    });
  const usedFace = await face(used);
  expect(usedFace.borderTopStyle).toBe('dashed');
  expect(usedFace.boxShadow).toBe('none');
  const restingFace = await face(pressed);
  expect(restingFace.background).not.toBe(restingFace.pressedFill);
  await page.getByTestId(TESTIDS.decryptoNumberOption(pressed)).hover();
  await page.mouse.down();
  const pressedFace = await face(pressed);
  expect(pressedFace.background).toBe(pressedFace.pressedFill);
}

/** Shows `:focus-visible` on `target`: focused, then left and re-entered from the keyboard. */
async function focusFromKeyboard(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
}

/** A Decrypto decode screen with `used` number keys already pressed into the guess draft. */
async function enterDecryptoDecode(
  page: Page,
  fixture: ReturnType<typeof decryptoDecodeFixture>,
): Promise<void> {
  await enterDecryptoStage(page, fixture);
  for (const number of fixture.used) {
    const key = page.getByTestId(TESTIDS.decryptoNumberOption(number));
    await key.click();
    await expect(key).toHaveAttribute('aria-disabled', 'true');
  }
  await parkPointer(page);
}

/**
 * The Decrypto stage at the samples' 390×664 (docs/decoding-battle-game-design.md): the past-clue
 * board in every step, from the tables the samples were drawn from (`decryptoPastClueData.ts`).
 * A board with lists is a scroll-driven fade (`blockScroller`), so those captures allow
 * scroll-driven animations.
 */
appTest.describe('Visual — decrypto stage', () => {
  appTest('decrypto encrypt, round 8', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
    await expectPage(app.page, 'decrypto-encrypt-round-8', { avatars: true, scrollDriven: true });
  });

  // A keyword wraps to two lines: every head still ends on one team rule (plan §4.6, equal heads).
  appTest('decrypto encrypt, long keywords', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoEncryptFixture({ data: 'extreme' }));
    // Each keyword sits in its column's head; the head's bottom edge carries the team rule.
    const bottoms = await Promise.all(
      [0, 1, 2, 3].map((index) =>
        page.getByTestId(TESTIDS.decryptoKeyword(index)).evaluate((word) => {
          const head = word.parentElement;
          if (head === null) throw new Error('[FAIL-FAST] Keyword outside a column head');
          return Math.round(head.getBoundingClientRect().bottom);
        }),
      ),
    );
    expect(new Set(bottoms).size).toBe(1);
    await expectPage(page, 'decrypto-encrypt-long', { avatars: true, scrollDriven: true });
  });

  appTest('decrypto encrypt, round 1', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'round1' }));
    await expectPage(app.page, 'decrypto-encrypt-round-1', { avatars: true });
  });

  for (const step of ['encrypt', 'guess'] as const) {
    appTest(`decrypto spectator, ${step}`, async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoSpectatorFixture({ step }));
      await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
      await expectPage(app.page, `decrypto-spectator-${step}`, {
        avatars: true,
        scrollDriven: true,
      });
    });
  }

  appTest('decrypto spectator, purple', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoSpectatorFixture({ step: 'guess' }));
    await page.getByTestId(TESTIDS.decryptoNoteFace('purple')).click();
    await expect(page.getByTestId(TESTIDS.decryptoNoteBoard('purple'))).toBeVisible();
    await parkPointer(page);
    await expectPage(page, 'decrypto-spectator-purple', { avatars: true, scrollDriven: true });
  });

  appTest('decrypto decode, round 1', async ({ app }) => {
    await enterDecryptoDecode(app.page, decryptoDecodeFixture({ data: 'round1' }));
    await expectPage(app.page, 'decrypto-decode-round-1', { avatars: true });
  });

  appTest('decrypto decode, round 2, a key used', async ({ app }) => {
    const { page } = app;
    const fixture = decryptoDecodeFixture({ data: 'round2', used: [4] });
    await enterDecryptoDecode(page, fixture);
    await expectBoardIsTheScroller(page, 'blue', { scrolls: false });
    await expectPage(page, 'decrypto-decode-round-2', { avatars: true, scrollDriven: true });
    await expectBoardKeyStates(page, { pressed: 2, used: 4 });
    await page.mouse.up();
  });

  appTest('decrypto intercept, round 2', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoInterceptFixture({ data: 'round2' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: false });
    await expectPage(app.page, 'decrypto-intercept-round-2', { avatars: true, scrollDriven: true });
  });

  for (const viewerTeam of ['blue', 'purple'] as const) {
    appTest(`decrypto decode, round 2, ${viewerTeam} key focused`, async ({ app }) => {
      const { page } = app;
      await enterDecryptoStage(page, decryptoDecodeFixture({ data: 'round2', viewerTeam }));
      await focusFromKeyboard(page, page.getByTestId(TESTIDS.decryptoNumberOption(1)));
      await expectPage(page, `decrypto-decode-round-2-${viewerTeam}-key-focused`, {
        avatars: true,
        scrollDriven: true,
      });
    });
  }

  appTest('decrypto encrypt, round 8, board focused', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoEncryptFixture({ data: 'typical' }));
    await focusFromKeyboard(page, page.getByTestId(TESTIDS.decryptoNoteBoard('blue')));
    await expectPage(page, 'decrypto-encrypt-round-8-board-focused', {
      avatars: true,
      scrollDriven: true,
    });
  });

  appTest('decrypto decode, round 8', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(page, 'blue', { scrolls: true });
    await expectBoardKeysFillAndPin(page);
    await expectPage(page, 'decrypto-decode-round-8', { avatars: true, scrollDriven: true });
  });

  appTest('decrypto decode, round 8, board scrolled to its end', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await page.getByTestId(TESTIDS.decryptoNoteBoard('blue')).evaluate((board) => {
      board.scrollTop = board.scrollHeight;
    });
    await expectPage(page, 'decrypto-decode-round-8-scrolled', {
      avatars: true,
      scrollDriven: true,
    });
  });

  for (const data of ['long', 'extreme'] as const) {
    appTest(`decrypto decode, ${data} clues`, async ({ app }) => {
      await enterDecryptoDecode(app.page, decryptoDecodeFixture({ data }));
      await expectBoardIsTheScroller(app.page, 'blue', { scrolls: true });
      await expectPage(app.page, `decrypto-decode-${data}`, { avatars: true, scrollDriven: true });
    });
  }

  appTest('decrypto intercept, round 8', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoInterceptFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: true });
    await expectPage(app.page, 'decrypto-intercept-round-8', { avatars: true, scrollDriven: true });
  });

  // 「两队每轮」 opens on the stage board's own face (rounds only), then the other team's face
  // adds that team's board.
  appTest('decrypto rounds drawer, both faces', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await page.getByTestId(TESTIDS.decryptoNoteDrawerKey).click();
    const own = page.getByTestId(TESTIDS.decryptoNoteDrawerFace('blue'));
    await expect(own).toHaveAttribute('aria-selected', 'true');
    await parkPointer(page);
    await expectPage(page, 'decrypto-rounds-drawer-own', { avatars: true, scrollDriven: true });
    await page.getByTestId(TESTIDS.decryptoNoteDrawerFace('purple')).click();
    await expect(page.getByTestId(TESTIDS.decryptoNoteDrawerFace('purple'))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await parkPointer(page);
    await expectPage(page, 'decrypto-rounds-drawer-other', { avatars: true, scrollDriven: true });
  });

  appTest('decrypto reveal in progress', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture({ stopAt: 'reveal' }));
    await expectPage(app.page, 'decrypto-reveal', { avatars: true });
  });

  appTest('decrypto round result, host', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoContinue)).toBeVisible();
    await expectPage(app.page, 'decrypto-round-result-host', { avatars: true });
  });

  // A seated player who is not the host waits for the host to open the next round (plan §5.4). A
  // fixture's page user is its room's host, so another context hosts a Decrypto room through the
  // real flow; the page user joins it by its code and takes a seat, and only then does the room
  // socket answer with the fixture (after a reload: routes catch sockets opened after them).
  appTest('decrypto round result, player', async ({ app, browser }) => {
    appTest.setTimeout(120_000);
    const { pages, contexts } = await createPlayerContexts(browser, 1);
    try {
      const host = new DecryptoRoomPage(pages[0]);
      await host.createGame(6, 'fixed');
      const roomCode = await host.getRoomCode();
      await app.page.setViewportSize(DECRYPTO_STAGE_VIEWPORT);
      const room = new RoomPage(app.page);
      await room.joinViaCode(roomCode);
      await room.seatAt(1);
      await serveRoomFixture(app.page, decryptoRoundResultPlayerFixture());
      await app.page.reload();
      await expect(app.page.getByTestId(TESTIDS.decryptoStage)).toBeVisible();
      await expect(app.page.getByTestId(TESTIDS.decryptoContinue)).toHaveCount(0);
      await parkPointer(app.page);
      await expectPage(app.page, 'decrypto-round-result-player', { avatars: true });
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });

  // Round 2's result has interception rows; only the decode row marks its wrong cell (N6).
  appTest('decrypto round 2 result', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture({ data: 'roundTwoResult' }));
    await expectPage(app.page, 'decrypto-round-result-round-2', { avatars: true });
  });

  appTest('decrypto encryptor waiting', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoWaitingFixture());
    await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
    await expectPage(app.page, 'decrypto-waiting', { avatars: true, scrollDriven: true });
  });

  for (const data of ['tiebreakRound8', 'tiebreakRound2'] as const) {
    appTest(`decrypto tiebreak, ${data}`, async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data }));
      await expectBoardIsTheScroller(app.page, 'purple', { scrolls: data === 'tiebreakRound8' });
      await expectPage(
        app.page,
        `decrypto-tiebreak-${data === 'tiebreakRound8' ? 'round-8' : 'round-2'}`,
        {
          avatars: true,
          scrollDriven: true,
        },
      );
    });
  }

  appTest('decrypto ended', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoOutcome)).toBeVisible();
    await expectPage(app.page, 'decrypto-ended', { avatars: true });
  });

  appTest('decrypto ended, shared', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoSharedEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoOutcome)).toBeVisible();
    await expectPage(app.page, 'decrypto-ended-shared', { avatars: true });
  });

  // The takeover screens read the bot's private view over HTTP: held, the stage shows it
  // loading; answered with a server error, it offers 重试.
  for (const answer of ['loading', 'failed'] as const) {
    appTest(`decrypto takeover, ${answer}`, async ({ app }) => {
      const { page } = app;
      const fixture = decryptoTakeoverFixture();
      await page.route('**/api/games/decrypto/rooms/*/takeover-view*', async (route) => {
        if (answer === 'failed') await route.fulfill({ status: 500, body: '' });
        // Held: never answered, so the read stays in flight for the capture.
      });
      await enterDecryptoStage(page, fixture);
      await takeOverDecryptoBot(page, fixture.botSeat);
      if (answer === 'failed') {
        await expect(page.getByTestId(TESTIDS.decryptoStage)).toContainText(
          '无法读取接管席位的游戏信息。',
        );
      } else {
        await expect(page.getByTestId(TESTIDS.decryptoStage)).toContainText(
          '正在读取接管席位的游戏信息',
        );
      }
      await parkPointer(page);
      await expectPage(page, `decrypto-takeover-${answer}`, { avatars: true });
    });
  }
});

/** Takes over `seat`'s bot from the stage HUD's roster sheet. */
async function takeOverDecryptoBot(page: Page, seat: number): Promise<void> {
  await page.getByTestId(TESTIDS.roomStageRosterChip).click();
  await expect(page.getByTestId(TESTIDS.roomStageRosterSheet)).toBeVisible();
  await page.getByTestId(TESTIDS.roomStageTakeOverButton(seat)).click();
  await expect(page.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
}

/**
 * The Decrypto stage under WebKit (the iPhone WeChat web view's engine), which draws the board's
 * sticky heads, its scroll-driven fade and the keys' fill itself.
 */
appTest.describe('Visual — decrypto stage, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest('decrypto encrypt, round 8, WebKit', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
    await expectPage(app.page, 'decrypto-webkit-iphone-encrypt-round-8', {
      avatars: true,
      scrollDriven: true,
    });
  });

  appTest('decrypto decode, round 8, WebKit', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(page, 'blue', { scrolls: true });
    await expectBoardKeysFillAndPin(page);
    await expectPage(page, 'decrypto-webkit-iphone-decode-round-8', {
      avatars: true,
      scrollDriven: true,
    });
  });

  appTest('decrypto tiebreak, round 8, WebKit', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data: 'tiebreakRound8' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: true });
    await expectPage(app.page, 'decrypto-webkit-iphone-tiebreak-round-8', {
      avatars: true,
      scrollDriven: true,
    });
  });

  appTest('decrypto tiebreak, round 2, WebKit', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data: 'tiebreakRound2' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: false });
    await expectPage(app.page, 'decrypto-webkit-iphone-tiebreak-round-2', {
      avatars: true,
      scrollDriven: true,
    });
  });
});

appTest.describe('Visual — rules, foldable width', () => {
  appTest.use({ viewport: { width: 700, height: 900 } });

  appTest('werewolf rules page at 700px', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await expect(app.page.getByTestId(TESTIDS.encyclopediaScreenRoot)).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-700');
  });

  appTest('avalon room rules at 700px', async ({ app }) => {
    const { page } = app;
    await openAvalonRoomRules(page);
    await selectAvalonQuickstart(page);
    await expectPage(page, 'avalon-room-rules-700', { avatars: true });
  });
});

async function openAvalonRoomRules(page: Page): Promise<void> {
  const room = await enterFixtureRoom(page, 'avalon', avalonNominationFixture());
  await room.clickRoomAction(TESTIDS.roomGuideButton('avalon'));
  await expect(page.getByTestId(TESTIDS.gameRulesTab('room'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId(TESTIDS.gameGuideScreenRoot('avalon'))).toContainText(
    '本局任务与组队',
  );
}

async function selectAvalonQuickstart(page: Page): Promise<void> {
  const play = page.getByTestId(TESTIDS.gameRulesTab('play'));
  await play.click();
  await expect(play).toHaveAttribute('aria-selected', 'true');
}

/** The twelve-seat werewolf room's rules sheet, open on its own tab (本局). */
async function openWerewolfRoomRules(page: Page): Promise<void> {
  await enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture());
  await new RoomPage(page).clickRoomAction(TESTIDS.roomEncyclopediaButton);
  await expect(page.getByTestId(TESTIDS.gameRulesTab('room'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

/**
 * The open werewolf rules sheet's 快速上手 tab with its loop scrolled into the sheet's body, shot
 * at the viewport the page was opened with (a describe's `viewport`, never a resize).
 */
async function expectWerewolfRulesQuickstart(page: Page, name: string): Promise<void> {
  const playTab = page.getByTestId(TESTIDS.gameRulesTab('play'));
  await playTab.click();
  await expect(playTab).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId(TESTIDS.gameRulesFlow).scrollIntoViewIfNeeded();
  await expectPage(page, name, { avatars: true });
}

/**
 * The rules loop in the room's sheet at a 360px viewport: check the stage phrases and the return
 * target as the available content width determines the layout. The page opens at that width:
 * a resized open sheet moves to its new resting point through a transform transition
 * (AppDialog.css), and a scroll into view measured during it lands at a different offset.
 */
appTest.describe('Visual — rules, narrowest cell', () => {
  appTest.use({ viewport: { width: 360, height: 780 } });

  appTest('werewolf room rules, 快速上手 at 360px', async ({ app }) => {
    const { page } = app;
    await openWerewolfRoomRules(page);
    await expectWerewolfRulesQuickstart(page, 'werewolf-room-rules-quickstart-360');
  });
});

/**
 * Rules at 390px (shared GameRules): a room's rules dialog (werewolf opens on 本局, then the
 * four-stage loop of 快速上手; avalon), a long rules page in both tabs, the
 * toolbox's one page. A room's rules open as a partly open sheet (docs/DESIGN.md「浮层」): avalon's
 * is also shot as it opens, its first screen; the other shots scroll the loop into the sheet's body.
 */
appTest.describe('Visual — rules', () => {
  appTest('werewolf room rules, 本局 and 快速上手', async ({ app }) => {
    const { page } = app;
    await openWerewolfRoomRules(page);
    await expectPage(page, 'werewolf-room-rules-room', { avatars: true });
    await expectWerewolfRulesQuickstart(page, 'werewolf-room-rules-quickstart');
  });

  appTest('avalon room rules', async ({ app }) => {
    const { page } = app;
    await openAvalonRoomRules(page);
    await expectPage(page, 'avalon-room-rules-first-screen', { avatars: true });
    await selectAvalonQuickstart(page);
    await page.getByTestId(TESTIDS.gameRulesFlow).scrollIntoViewIfNeeded();
    await expectPage(page, 'avalon-room-rules', { avatars: true });
  });

  appTest('secret hitler rules page, both tabs', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/secrethitler/guide');
    await expect(page.getByTestId(TESTIDS.gameGuideHeading)).toBeVisible();
    await expectPage(page, 'secrethitler-rules-quickstart');
    await page.getByTestId(TESTIDS.gameRulesTab('full')).click();
    await expect(page.getByTestId(TESTIDS.gameRulesTab('full'))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectPage(page, 'secrethitler-rules-full');
  });

  appTest('toolbox rules page, no tabs', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/toolbox/guide');
    await expect(page.getByTestId(TESTIDS.gameGuideHeading)).toBeVisible();
    await expect(page.getByTestId(TESTIDS.gameRulesTab('full'))).toHaveCount(0);
    await expectPage(page, 'toolbox-rules');
  });
});

/**
 * A board's strategy, folded and opened. The panel scrolls inside itself, so the window is tall
 * enough to show the opened guide whole; the width stays 390px.
 */
appTest.describe('Visual — board strategy', () => {
  appTest.use({ viewport: { width: 390, height: 2400 } });

  appTest('werewolf board strategy, folded and opened', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    const strategy = await boardPicker.openStrategy('预女猎白');
    await expectPage(page, 'werewolf-board-strategy-folded');
    await openEveryFold(strategy);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-strategy-opened');
  });

  // The ruled folds held in all four tones: 好人 (good), 狼人 (evil), 第三方 (third), 更多 (neutral).
  appTest('werewolf board strategy with a third party, folds pressed', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.openStrategy('吹笛者', TemplateCategory.ThirdParty);
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'werewolf-board-strategy-third-party-pressed',
      `[data-testid="${TESTIDS.boardStrategyPanel}"] [data-testid="${TESTIDS.disclosureSummary}"]`,
    );
  });
});

type RevealQuestion = '查看身份？' | '查看词卡？';

/**
 * Taps 查看身份 (or 查看词卡) and its question's 查看: the reveal dialog opens and its entrance
 * starts.
 */
async function startIdentityReveal(
  page: Page,
  question: RevealQuestion,
  dialogTestId: string,
): Promise<void> {
  await (await new RoomPage(page).viewIdentityButton()).click();
  // 查看 only opens the reveal (RoomPage.reopenRole precedent); its 知道了 is the submit key.
  await pressPromptButton(page, {
    title: question,
    buttonIndex: 1,
    buttonLabel: '查看',
    command: null,
  });
  await expect(page.getByTestId(dialogTestId)).toBeVisible();
}

/**
 * Opens the host's own identity reveal through 查看身份 and its question, and waits for its dwell
 * frame: 知道了 unlocks once the entrance has played (under reduced motion, the 200ms fade; at full
 * motion, the whole sequence; a first view also waits for its line art to decode).
 */
async function openIdentityReveal(
  page: Page,
  question: RevealQuestion,
  dialogTestId: string,
  { unlockTimeout }: { readonly unlockTimeout?: number } = {},
): Promise<void> {
  await startIdentityReveal(page, question, dialogTestId);
  const confirm = page.getByTestId(TESTIDS.roleCardConfirmButton);
  await expect(confirm).toHaveText('知道了');
  await expect(confirm).not.toHaveAttribute('aria-disabled', 'true', { timeout: unlockTimeout });
  // The question's 查看 tap leaves the pointer over the reveal; park it so 知道了 shows no hover.
  await page.mouse.move(0, 0);
}

/** Parks the pointer off the card, so the key under the last tap shows no hover. */
async function parkPointer(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
}

/**
 * Role introductions: the identity card's `intro` entrance (the dwell frame without line art or
 * ink, the keys 关闭 / AI 攻略 / board key), from the config page, the encyclopedia and a game
 * room's public view (a glyph card).
 */
appTest.describe('Visual — role introductions', () => {
  appTest(
    'role information reflows around the card and keeps the close key reachable',
    async ({ app }) => {
      const { page } = app;
      await gotoWithRetry(page, '/game/werewolf/guide?roleId=seer');
      const plate = page.getByTestId(TESTIDS.roleCardName);
      await expect(plate).toHaveText('预言家');
      await setRootTextScale(page, 200);
      const close = page.getByTestId(TESTIDS.roleIntroCloseButton);
      for (const viewport of [
        { width: 320, height: 568 },
        { width: 844, height: 390 },
      ]) {
        await page.setViewportSize(viewport);
        const bounds = await plate.evaluate(async (title) => {
          await document.fonts.ready;
          const scene = title.closest('.identity-reveal-scene');
          const info = scene?.querySelector('.identity-reveal-info');
          const card = title.closest('.identity-reveal-card');
          const skills = scene?.querySelector('.identity-skill-box');
          if (!info || !card || !skills) throw new Error('[FAIL-FAST] incomplete reveal');
          const facts = info.getBoundingClientRect();
          const portrait = card.getBoundingClientRect();
          const description = skills.getBoundingClientRect();
          const name = title.getBoundingClientRect();
          return {
            separate:
              portrait.bottom <= facts.top &&
              (facts.bottom <= description.top || facts.right <= description.left),
            plateFits:
              title.scrollWidth <= title.clientWidth &&
              name.left >= portrait.left &&
              name.right <= portrait.right,
            infoFits: info.scrollWidth <= info.clientWidth && facts.width >= portrait.width,
          };
        });
        expect(bounds).toEqual({ separate: true, plateFits: true, infoFits: true });
        await close.scrollIntoViewIfNeeded();
        await expect(close).toBeInViewport({ ratio: 1 });
      }
      await close.click();
      await expect(plate).toBeHidden();
    },
  );

  appTest('werewolf config, witch with its variant switch', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await selectGameMode(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await config.openRoleCard('witch');
    // An introduction opens on 关闭, the one key that leaves without a decision.
    await expect(page.getByTestId(TESTIDS.roleIntroCloseButton)).toBeFocused();
    await parkPointer(page);
    await expectPage(page, 'intro-werewolf-config-witch', { scrollDriven: true });
  });

  appTest('werewolf encyclopedia, seer', async ({ app }) => {
    const { page } = app;
    // The roleId deep link opens the roles segment with the seer's introduction.
    await gotoWithRetry(page, '/game/werewolf/guide?roleId=seer');
    await expect(page.getByTestId(TESTIDS.roleCardName)).toHaveText('预言家');
    await parkPointer(page);
    await expectPage(page, 'intro-werewolf-encyclopedia-seer', { scrollDriven: true });
  });

  appTest('fibking public result, a seated player with their own portrait', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'fibking', fibkingEndedFixture());
    await new FibRoomPage(page).viewResult();
    await parkPointer(page);
    await expectPage(page, 'intro-fibking-public-result', { scrollDriven: true });
  });

  appTest('fibking public result, a spectator on the glyph card', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'fibking', fibkingSpectatorEndedFixture());
    // A spectator's result carries no identity of their own, so it opens without asking.
    await new FibRoomPage(page).clickRoomAction(TESTIDS.fibViewResultButton);
    const modal = page.getByTestId(TESTIDS.fibIdentityModal);
    await expect(modal.getByTestId(TESTIDS.fibIdentityRole)).toHaveText('公开结果');
    await parkPointer(page);
    await expectPage(page, 'intro-fibking-spectator-result', { scrollDriven: true });
  });
});

/** Undercover pairs from 4 to 16 characters (the word editor's limit), shot from the civilian's side. */
const UNDERCOVER_LONG_WORD_PAIRS = [
  [4, { id: 'pair-4', wordA: '冰糖葫芦', wordB: '拔丝地瓜' }],
  [7, { id: 'pair-7', wordA: '西红柿鸡蛋盖饭', wordB: '青椒土豆丝盖饭' }],
  [
    10,
    {
      id: 'pair-10',
      wordA: '老北京炸酱面配黄瓜丝',
      wordB: '上海葱油拌面加荷包蛋',
    },
  ],
  [
    16,
    {
      id: 'pair-16',
      wordA: '超大号珍珠奶茶加椰果去冰少糖套餐',
      wordB: '超大号芋泥奶茶加布丁去冰半糖套餐',
    },
  ],
] as const;

appTest.describe('Visual — identity reveal dwell frames', () => {
  appTest('werewolf avenger, first view', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-werewolf-avenger-first', { scrollDriven: true });
  });

  // `visual-390` runs with reduced motion; this frame is where the full-motion sequence comes to
  // rest.
  appTest('werewolf avenger, first view at full motion', async ({ app }) => {
    await app.page.emulateMedia({ reducedMotion: 'no-preference' });
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal, {
      unlockTimeout: FULL_MOTION_REVEAL_UNLOCK_TIMEOUT_MS,
    });
    await expectPage(app.page, 'reveal-werewolf-avenger-first-full', { scrollDriven: true });
  });

  appTest('werewolf avenger, review', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('review'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-werewolf-avenger-review', { scrollDriven: true });
  });

  appTest('avalon, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'avalon', avalonViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-avalon-first', { scrollDriven: true });
  });

  appTest('secret hitler, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', secrethitlerViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-secrethitler-first', { scrollDriven: true });
  });

  appTest('fibking, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'fibking', fibkingViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.fibIdentityModal);
    await expectPage(app.page, 'reveal-fibking-first', { scrollDriven: true });
  });

  for (const role of ['civilian', 'undercover', 'blank'] as const) {
    appTest(`undercover ${role}, first view`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture(role, UNDERCOVER_TEST_WORD_PAIR),
      );
      await openIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await expectPage(app.page, `reveal-undercover-${role}-first`, { scrollDriven: true });
    });
  }

  // The plate only says 「你的词」; the word wraps in the left column at any length.
  for (const [length, wordPair] of UNDERCOVER_LONG_WORD_PAIRS) {
    appTest(`undercover civilian, ${length}-character word`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture('civilian', wordPair),
      );
      await openIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await expectPage(app.page, `reveal-undercover-word-${length}`, { scrollDriven: true });
    });
  }
});

/**
 * Moments of the reveal's ink stage, in ms from the entrance start (theme/motion.ts):
 * - `bloom`: early in the bloom, the line art inside a small frayed disc (its edge on screen);
 * - `hold`: the disc at full size, the whole drawing under its name (the frame iOS WebKit once
 *   left without any line art, PR #556);
 * - `flood`: the ink half closed in, the drawing inside the frayed hole.
 * Only the ink stage is shot this way: from the flip on, Linux Playwright WebKit shows the card's
 * back where Chromium shows its face, frozen or not, and also in a review (no animation) and in a
 * bare textbook flip card (preserve-3d with backface-visibility: hidden and its -webkit- form;
 * CI runs 47552335111, 47552937558, 47553614927). That is Linux WebKit's 3D rendering under this
 * project's settings (only run with the iPhone 13 description), not the freezing and not the
 * component, so a frame with the card in it would not be a trustworthy baseline here; whether iOS
 * WebKit shows the face is checked on a real iPhone.
 */
const T = IDENTITY_REVEAL_TIMELINE;
const REVEAL_INK_MOMENTS = [
  ['bloom', T.bloomStart + T.bloom * 0.3],
  ['hold', (T.bloomStart + T.bloom + T.floodStart) / 2],
  ['flood', T.floodStart + T.flood / 2],
] as const;

/**
 * Stops the full-motion entrance at `ms` from its start. The entrance starts when the art has
 * decoded (`data-ready`); every animation of it is a CSS animation on the document timeline started
 * then. Once `data-ready` is seen, every document-timeline animation on the page is paused and
 * seeked to `ms`: the entrance's land on that moment, and the rest (the dialog's own ≤ 200 ms
 * entrance, earlier transitions) on their finished state, so the frame is one moment. Scroll-driven
 * animations (the skill box) run on their own timeline and are left alone: seeking one throws.
 */
async function freezeRevealEntrance(page: Page, dialogTestId: string, ms: number): Promise<void> {
  // `data-ready` marks the start of the entrance; no test ID carries it, so it is read inside the
  // dialog (a measurement exception like the avatar probe's class).
  const dialog = page.getByTestId(dialogTestId);
  await expect
    .poll(() => dialog.evaluate((root) => root.querySelector('[data-ready="true"]') !== null))
    .toBe(true);
  const frozen = await page.evaluate((at) => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.timeline === document.timeline);
    for (const animation of running) {
      animation.pause();
      animation.currentTime = at;
    }
    return running.length;
  }, ms);
  expect(frozen, 'reveal entrance animations to freeze').toBeGreaterThan(0);
}

/**
 * The fitted drop-downs under WebKit (the iPhone WeChat web view's engine): each keeps one width
 * and draws every label whole. Its width once came from a character-count estimate in `ic` and
 * `ch` that iOS WebKit resolved narrower than the glyphs drawn, so every value showed an ellipsis.
 */
appTest.describe('Visual — fitted drop-downs, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest('appearance rarity', async ({ app }) => {
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.raritySelect));
  });

  appTest('werewolf encyclopedia factions and board categories', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.encyclopediaFactionSelect));
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('boards')).click();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.boardsGuideCategorySelect));
  });
});

appTest.describe('Visual — identity reveal ink, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  for (const [moment, ms] of REVEAL_INK_MOMENTS) {
    appTest(`werewolf avenger, ink ${moment}`, async ({ app }) => {
      await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
      await startIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
      await freezeRevealEntrance(app.page, TESTIDS.roleCardModal, ms);
      await app.page.mouse.move(0, 0);
      await expectPage(app.page, `reveal-webkit-iphone-ink-${moment}`, { frozen: true });
    });

    // Every undercover face draws the same mystery figure under 「？？？」 (the blank's too).
    appTest(`undercover civilian, ink ${moment}`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture('civilian', UNDERCOVER_TEST_WORD_PAIR),
      );
      await startIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await freezeRevealEntrance(app.page, TESTIDS.undercoverWordModal, ms);
      await app.page.mouse.move(0, 0);
      await expectPage(app.page, `reveal-webkit-iphone-undercover-ink-${moment}`, {
        frozen: true,
      });
    });
  }
});

/**
 * The room menu (docs/room-action-zone-design.md §4.2), opened over every game's room as its host
 * (the page user is always the fixture's host, `serveRoomFixture`), plus the fibking spectator and
 * a seated player in a real werewolf lobby.
 * Every viewer and row state the menu draws (a player, a spectator, a locked row with its reason,
 * a row in flight, a pressed tile, the shared danger keys, a host sub-group) is pinned on the UI
 * gallery's room-menu page (`/__bench/ui/room-menu?menu=<id>`) below, which opens one of the menus
 * `galleryRoomMenus.ts` builds from the shared builders in the room's own menu sheet; a game's own
 * danger key is shot in its real room (the party tool's 结束身份 below).
 */
async function expectRoomMenu(page: Page, name: string): Promise<void> {
  await new RoomPage(page).openMenu();
  await page.mouse.move(0, 0);
  await expectMenuSheet(page, `room-menu-${name}`, { avatars: true });
}

/**
 * Shoots the open room-menu sheet with the page. The page shot shows the sheet as it opens: every
 * menu fits its sheet at the widths shot, so the shot shows all of it. A menu that outgrows its
 * sheet fails here, to be shot scrolled too.
 */
async function expectMenuSheet(page: Page, name: string, { avatars = false } = {}): Promise<void> {
  const body = page.getByTestId(TESTIDS.roomMenuSheetBody);
  const overflows = await body.evaluate((element) => element.scrollHeight > element.clientHeight);
  expect(overflows, `room menu ${name} fits its sheet`).toBe(false);
  await expectPage(page, name, { avatars });
}

/** A party-tool room created through the real flow with its default config, as its host. */
async function enterToolboxRoom(page: Page): Promise<void> {
  // Party tools open from their own home card, not the game picker.
  await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
  await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
  await new RoomPage(page).waitForReady('created');
}

/** A room created through the real flow with its default config, before the round starts. */
async function enterLobby(page: Page, gameType: 'pictionary' | 'spotmatch' | 'toolbox') {
  if (gameType === 'toolbox') {
    await enterToolboxRoom(page);
    return;
  }
  await enterSessionRoom(page, gameType);
}

const ROOM_MENU_ROOMS: readonly {
  readonly name: string;
  readonly enter: (page: Page) => Promise<unknown>;
}[] = [
  {
    name: 'werewolf-lobby',
    enter: async (page) => {
      await enterWerewolfFixtureRoom(page, werewolfNominationFixture());
    },
  },
  {
    name: 'werewolf-night',
    enter: (page) => enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture()),
  },
  {
    name: 'werewolf-sheriff-vote',
    enter: (page) => enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture()),
  },
  {
    name: 'werewolf-ended',
    enter: (page) => enterWerewolfFixtureRoom(page, werewolfSheriffEndedFixture()),
  },
  { name: 'avalon', enter: (page) => enterFixtureRoom(page, 'avalon', avalonNominationFixture()) },
  {
    name: 'secrethitler',
    enter: (page) => enterFixtureRoom(page, 'secrethitler', secrethitlerViewingFixture()),
  },
  { name: 'fibking', enter: (page) => enterFixtureRoom(page, 'fibking', fibkingViewingFixture()) },
  {
    name: 'fibking-spectator',
    enter: (page) => enterFixtureRoom(page, 'fibking', fibkingSpectatorEndedFixture()),
  },
  {
    name: 'undercover',
    enter: (page) =>
      enterFixtureRoom(
        page,
        'undercover',
        undercoverViewingFixture('civilian', UNDERCOVER_TEST_WORD_PAIR),
      ),
  },
  {
    name: 'drawguess',
    enter: (page) => enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture()),
  },
  {
    name: 'decrypto',
    enter: (page) => enterFixtureRoom(page, 'decrypto', decryptoRoundTwoFixture()),
  },
  {
    name: 'storyrelay',
    enter: (page) => enterFixtureRoom(page, 'storyrelay', storyRelaySecondStepFixture()),
  },
  { name: 'pictionary-lobby', enter: (page) => enterLobby(page, 'pictionary') },
  { name: 'spotmatch-lobby', enter: (page) => enterLobby(page, 'spotmatch') },
  { name: 'toolbox-lobby', enter: (page) => enterLobby(page, 'toolbox') },
  {
    // Identities dealt: the host's 结束身份 is the menu's danger key.
    name: 'toolbox-identity',
    enter: async (page) => {
      await serveRoomFixture(page, toolboxIdentityActiveFixture());
      await enterToolboxRoom(page);
    },
  },
];

appTest.describe('Visual — room menu', () => {
  for (const room of ROOM_MENU_ROOMS) {
    appTest(`room menu, ${room.name}`, async ({ app }) => {
      appTest.setTimeout(120_000);
      await room.enter(app.page);
      await expectRoomMenu(app.page, room.name);
    });
  }

  // A seated player's menu in a real room: another context hosts a werewolf room through the real
  // flow; the page user joins it by its code and takes a seat (a fixture's page user is its host).
  appTest('room menu, werewolf lobby as a seated player', async ({ app, browser }) => {
    appTest.setTimeout(120_000);
    const { pages, contexts } = await createPlayerContexts(browser, 1);
    try {
      const host = pages[0];
      await startRoomCreation(host, 'werewolf');
      const boardPicker = new BoardPickerPage(host);
      await boardPicker.waitForReady();
      await boardPicker.selectDefaultTemplate();
      const config = new ConfigPage(host);
      await config.waitForReady();
      await config.clickCreate();
      await waitForRoomScreenReady(host, { entry: 'created' });
      const roomCode = await extractRoomCode(host);
      const room = new RoomPage(app.page);
      await room.joinViaCode(roomCode);
      await room.seatAt(0);
      await expectRoomMenu(app.page, 'werewolf-lobby-player');
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });

  // An unfolded foldable: the sheet sits centred as a card from 600px; the grid keeps its columns.
  appTest('room menu, werewolf ended at 700px', async ({ app }) => {
    appTest.setTimeout(120_000);
    await app.page.setViewportSize({ width: 700, height: 844 });
    await enterWerewolfFixtureRoom(app.page, werewolfSheriffEndedFixture());
    await expectRoomMenu(app.page, 'werewolf-ended-700');
  });
});

const GALLERY_ROOM_MENU_BLOCKS = [
  'host-lobby',
  'host-ended',
  'host-locked',
  'player',
  'spectator',
] as const;

type GalleryRoomMenu = (typeof GALLERY_ROOM_MENU_BLOCKS)[number];

/**
 * Opens one gallery menu in the room's menu sheet from its menu key, as the room header opens it
 * (an unknown id fails fast on the page).
 */
async function openRoomMenuGallery(page: Page, block: GalleryRoomMenu): Promise<Locator> {
  await suppressVersionAnnouncement(page);
  await gotoWithRetry(page, `/__bench/ui/room-menu?menu=${block}`);
  await expect(page.getByTestId(TESTIDS.uiGalleryRoomMenusRoot)).toBeVisible();
  await page.getByTestId(TESTIDS.uiGalleryTarget('room-menu-open')).click();
  const sheet = page.getByTestId(TESTIDS.roomMenuSheet);
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * The gallery menus and their interactive states (a pressed tile, a row in flight, the foldable
 * width), each open in the room's menu sheet and shot with the page under the project that runs
 * them: `baseline` names each shot from its state.
 */
/** Opens the host-locked menu with its bots row submitted and still in flight (busy, spinning). */
async function openRoomMenuWithRowInFlight(page: Page): Promise<void> {
  const sheet = await openRoomMenuGallery(page, 'host-locked');
  await sheet.getByTestId(TESTIDS.roomMarkBotsViewedButton).click();
  // Its confirmation is the builder's own (buildMarkBotsViewedAction); confirmed, it submits.
  // The bench gallery has no room link: the row's submit goes nowhere, so no command is declared.
  await pressPromptButton(page, { title: '标记机器人已查看？', buttonIndex: 1, command: null });
  // A pressed row closes the menu, as in the room; reopened, the menu shows the row in flight.
  await expect(sheet).toBeHidden();
  await page.getByTestId(TESTIDS.uiGalleryTarget('room-menu-open')).click();
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId(TESTIDS.roomMarkBotsViewedButton)).toHaveAttribute(
    'aria-busy',
    'true',
  );
  await page.mouse.move(0, 0);
}

function describeGalleryRoomMenus(baseline: (state: string) => string): void {
  test.describe('states', () => {
    for (const block of GALLERY_ROOM_MENU_BLOCKS) {
      test(`room menu ${block}`, async ({ page }) => {
        await openRoomMenuGallery(page, block);
        await page.mouse.move(0, 0);
        await expectMenuSheet(page, baseline(block));
      });
    }

    test('room menu tile pressed', async ({ page }) => {
      const sheet = await openRoomMenuGallery(page, 'host-lobby');
      await sheet.getByTestId(TESTIDS.roomSettingsButton).hover();
      await page.mouse.down();
      await expectMenuSheet(page, baseline('host-lobby-pressed'));
      await page.mouse.up();
    });

    test('room menu row in flight', async ({ page }) => {
      await openRoomMenuWithRowInFlight(page);
      await expectMenuSheet(page, baseline('host-locked-busy'));
    });
  });

  test.describe('foldable', () => {
    test.use({ viewport: { width: 700, height: 844 } });

    test('room menu host-lobby at 700px', async ({ page }) => {
      await openRoomMenuGallery(page, 'host-lobby');
      await page.mouse.move(0, 0);
      await expectMenuSheet(page, baseline('host-lobby-700'));
    });
  });
}

/** Collapse level, row geometry and touch spacing of the stage HUD's primary row. */
interface HudBox {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

interface StageHudLayout {
  readonly fit: number;
  readonly overflowX: number;
  readonly rowLeft: number;
  readonly lead: { readonly top: number; readonly box: HudBox };
  readonly context: HudBox;
  readonly trail: { readonly top: number; readonly left: number; readonly box: HudBox };
}

/**
 * Reads the stage HUD's primary row (`data-fit` and the boxes of its leading chip, context slot
 * and trailing group) by their RoomStageHud classes inside the HUD's test ID, a measurement
 * exception to the test-ID rule (e2e/AGENTS.md).
 */
function measureStageHud(page: Page): Promise<StageHudLayout> {
  return page.getByTestId(TESTIDS.roomStageHud).evaluate((hud) => {
    const pick = (selector: string) => {
      const element = hud.querySelector<HTMLElement>(selector);
      if (element === null) throw new Error(`[FAIL-FAST] Stage HUD has no ${selector}`);
      return element;
    };
    const boxOf = (element: HTMLElement) => {
      const { left, right, top, bottom } = element.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const row = pick('.room-stage-hud-row');
    const lead = pick('.room-stage-hud-row > .room-stage-chip');
    const trail = pick('.room-stage-hud-trail');
    return {
      fit: Number(row.dataset.fit),
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      rowLeft: row.getBoundingClientRect().left,
      lead: { top: lead.offsetTop, box: boxOf(lead) },
      context: boxOf(pick('.room-stage-hud-context')),
      trail: {
        top: trail.offsetTop,
        left: trail.getBoundingClientRect().left,
        box: boxOf(trail),
      },
    };
  });
}

function intersects(a: HudBox, b: HudBox): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/** Centre of an element's box. */
async function centreOf(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (box === null) throw new Error('[FAIL-FAST] Element has no box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * The stage HUD's layout rules at the page's width (docs/room-stage-layout-design.md): nothing
 * scrolls sideways; the leading chip, the context and the trailing group never overlap; at level
 * 5 the trailing group wraps below the leading chip, flush left; with a controlled seat, 退出 and
 * the roster key keep 44px between their centres. Records the level reached as an annotation.
 */
async function expectStageHudLayout(page: Page, { takeover }: { readonly takeover: boolean }) {
  const layout = await measureStageHud(page);
  test.info().annotations.push({
    type: 'data-fit',
    description: `${page.viewportSize()?.width}px: ${layout.fit}`,
  });
  expect(layout.overflowX, 'no sideways scroll').toBeLessThanOrEqual(0);
  expect(intersects(layout.lead.box, layout.context), 'lead chip and context').toBe(false);
  expect(intersects(layout.context, layout.trail.box), 'context and trailing group').toBe(false);
  expect(intersects(layout.lead.box, layout.trail.box), 'lead chip and trailing group').toBe(false);
  if (layout.fit === 5) {
    expect(layout.trail.top, 'the trailing group wraps').toBeGreaterThan(layout.lead.top);
    expect(layout.trail.left, 'the wrapped group starts flush left').toBe(layout.rowLeft);
  }
  if (takeover) {
    const release = await centreOf(page.getByTestId(TESTIDS.controlledSeatReleaseButton));
    const roster = await centreOf(page.getByTestId(TESTIDS.roomStageRosterChip));
    expect(Math.hypot(release.x - roster.x, release.y - roster.y)).toBeGreaterThanOrEqual(44);
  }
  return layout;
}

/** Opens a game's stage-HUD gallery page at `width` with its query. */
async function openStageHudGallery(
  page: Page,
  game: 'decrypto' | 'spotmatch',
  width: number,
  query: string,
): Promise<void> {
  await page.setViewportSize({ width, height: 844 });
  await suppressVersionAnnouncement(page);
  await gotoWithRetry(page, `/__bench/ui/stage-hud/${game}?${query}`);
  await expect(page.getByTestId(TESTIDS.uiGalleryStageHudRoot)).toBeVisible();
  await page.mouse.move(0, 0);
}

const STAGE_HUD_DECRYPTO_WIDTHS = [390, 375, 360, 320] as const;

/**
 * Decrypto's HUD at the 390px design width stays one row (docs/room-stage-layout-design.md):
 * level 0 on the player's own seat, at most level 4 with a controlled seat — level 5 wraps.
 */
function expectDecryptoHudSingleRowAt390(
  layout: StageHudLayout,
  { takeover }: { readonly takeover: boolean },
) {
  if (takeover) expect(layout.fit, '390px with a controlled seat').toBeLessThanOrEqual(4);
  else expect(layout.fit, '390px on the own seat').toBe(0);
}
const STAGE_HUD_SPOTMATCH_FEEDBACK = ['idle', 'success', 'wrong', 'longest'] as const;

/**
 * The shared stage HUD (UI gallery, `/__bench/ui/stage-hud/<game>`): Decrypto at each width and
 * Spot-match in each feedback state, with and without a controlled seat (a takeover a real room
 * shows only after reading the bot's private view), and an urgent roster.
 */
test.describe('Visual — stage HUD (UI gallery)', () => {
  for (const takeover of [false, true]) {
    const mode = takeover ? 'takeover' : 'own';
    for (const width of STAGE_HUD_DECRYPTO_WIDTHS) {
      test(`stage HUD decrypto, ${mode}, ${width}px`, async ({ page }) => {
        await openStageHudGallery(page, 'decrypto', width, `takeover=${Number(takeover)}`);
        const layout = await expectStageHudLayout(page, { takeover });
        if (width === 390) expectDecryptoHudSingleRowAt390(layout, { takeover });
        await expectPage(page, `gallery-stage-hud-decrypto-${mode}-${width}`);
      });
    }
    for (const feedback of STAGE_HUD_SPOTMATCH_FEEDBACK) {
      test(`stage HUD spotmatch, ${mode}, ${feedback}`, async ({ page }) => {
        await openStageHudGallery(
          page,
          'spotmatch',
          390,
          `takeover=${Number(takeover)}&feedback=${feedback}`,
        );
        await expectStageHudLayout(page, { takeover });
        await expectPage(page, `gallery-stage-hud-spotmatch-${mode}-${feedback}`);
      });
    }
  }

  // The longest title under a takeover at the narrower widths: truncated, never sideways scroll.
  for (const width of [360, 320] as const) {
    test(`stage HUD spotmatch, takeover, longest, ${width}px`, async ({ page }) => {
      await openStageHudGallery(page, 'spotmatch', width, 'takeover=1&feedback=longest');
      await expectStageHudLayout(page, { takeover: true });
      await expectPage(page, `gallery-stage-hud-spotmatch-takeover-longest-${width}`);
    });
  }

  test('stage HUD decrypto, urgent roster, collapsed', async ({ page }) => {
    await openStageHudGallery(page, 'decrypto', 320, 'takeover=1&urgent=1');
    const layout = await expectStageHudLayout(page, { takeover: true });
    expect(layout.fit, 'the urgent roster is shot past level 0').toBeGreaterThanOrEqual(1);
    await expectPage(page, 'gallery-stage-hud-decrypto-urgent-320');
  });
});

test.describe('Visual — stage HUD (UI gallery), WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('stage HUD decrypto, takeover, 390px, WebKit', async ({ page }) => {
    await openStageHudGallery(page, 'decrypto', 390, 'takeover=1');
    const layout = await expectStageHudLayout(page, { takeover: true });
    expectDecryptoHudSingleRowAt390(layout, { takeover: true });
    await expectPage(page, 'gallery-stage-hud-webkit-iphone-decrypto-takeover-390');
  });
});

test.describe('Visual — room menu (UI gallery)', () => {
  describeGalleryRoomMenus((state) => `gallery-room-menu-${state}`);
});

// Forced colours drop every shadow and tint the tiles draw their states with: press.css draws a
// pressed key's Highlight ring and global.css an unavailable key's GrayText.
test.describe('Visual — room menu (UI gallery), forced colours', () => {
  test.use({ forcedColors: 'active' });

  test('room menu tile pressed', async ({ page }) => {
    const sheet = await openRoomMenuGallery(page, 'host-lobby');
    await sheet.getByTestId(TESTIDS.roomSettingsButton).hover();
    await page.mouse.down();
    await expectMenuSheet(page, 'gallery-room-menu-forced-colors-host-lobby-pressed');
    await page.mouse.up();
  });

  test('room menu locked rows', async ({ page }) => {
    await openRoomMenuGallery(page, 'host-locked');
    await page.mouse.move(0, 0);
    await expectMenuSheet(page, 'gallery-room-menu-forced-colors-host-locked');
  });
  // A busy row: GrayText face, its spinner keeping its own two system colours.
  test('room menu row in flight', async ({ page }) => {
    await openRoomMenuWithRowInFlight(page);
    await expectMenuSheet(page, 'gallery-room-menu-forced-colors-host-locked-busy');
  });

  // Keyboard focus and press together: the focus ring stays outside the edge and doubles.
  test('room menu tile focused and pressed', async ({ page }) => {
    const sheet = await openRoomMenuGallery(page, 'host-lobby');
    await page.mouse.move(0, 0);
    await sheet.getByTestId(TESTIDS.roomSettingsButton).focus();
    await page.keyboard.down('Space');
    await expectMenuSheet(page, 'gallery-room-menu-forced-colors-host-lobby-focus-pressed');
    await page.keyboard.up('Space');
  });
});

// An empty seat's rest edge is dashed: held under forced colours it draws the dotted press ring
// (press.css), a line no rest edge uses, so the press does not read as the seat at rest.
appTest.describe('Visual — room seat board, forced colours', () => {
  appTest.use({ forcedColors: 'active' });

  appTest('empty seat pressed', async ({ app }) => {
    const { page } = app;
    const room = await enterSessionRoom(page, 'pictionary');
    // The host sits at most at the first seat of a new room: the second is empty.
    const seat = room.getSeatTile(1);
    await expect(seat).toHaveAttribute('data-empty', 'true');
    await seat.hover();
    await expect(seat).toHaveScreenshot('room-seat-forced-colors-empty.png');
    await page.mouse.down();
    await expect(seat).toHaveScreenshot('room-seat-forced-colors-empty-pressed.png');
    await page.mouse.up();
  });
});

// More contrast reinforces the hairline greys (tile edges, separators) to the field-border ink
// (`moreContrastColors` in theme/colors.ts).
test.describe('Visual — room menu (UI gallery), more contrast', () => {
  test.use({ contrast: 'more' });

  test('room menu tile pressed', async ({ page }) => {
    const sheet = await openRoomMenuGallery(page, 'host-lobby');
    await sheet.getByTestId(TESTIDS.roomSettingsButton).hover();
    await page.mouse.down();
    await expectMenuSheet(page, 'gallery-room-menu-more-contrast-host-lobby-pressed');
    await page.mouse.up();
  });
});

// WebKit (the iPhone WeChat web view's engine) draws subgrid, the shared lines, the tile faces
// and their pressed and busy looks itself: the same menus and states again under WebKit.
test.describe('Visual — room menu (UI gallery), WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  describeGalleryRoomMenus((state) => `gallery-room-menu-webkit-iphone-${state}`);
});

const GALLERY_RANKING_CASES = [
  'round-6',
  'round-15',
  'round-20',
  'round-all-zero',
  'standings-8',
  'final-6',
  'final-tie-first',
  'final-all-zero',
  'final-20',
  'spotmatch-final',
] as const;

/** Opens one gallery ranking (an unknown id fails fast on the page) and shoots the whole page. */
async function expectGalleryRanking(page: Page, id: string, name: string): Promise<void> {
  await suppressVersionAnnouncement(page);
  await gotoWithRetry(page, `/__bench/ui/ranking?case=${id}`);
  await expect(page.getByTestId(TESTIDS.uiGalleryRankingRoot)).toBeVisible();
  await page.mouse.move(0, 0);
  await expectPage(page, name, { avatars: true });
}

// The shared RoomRanking (docs/DESIGN.md「Ranking」): every use and state on the gallery's ranking
// page, long tables shot whole.
test.describe('Visual — ranking (UI gallery)', () => {
  for (const id of GALLERY_RANKING_CASES) {
    test(`ranking ${id}`, async ({ page }) => {
      await expectGalleryRanking(page, id, `gallery-ranking-${id}`);
    });
  }
});

// Forced colours drop the tile fills and the bar: the tiles, rank discs and points tiles keep a
// system-colour edge.
test.describe('Visual — ranking (UI gallery), forced colours', () => {
  test.use({ forcedColors: 'active' });

  test('ranking final-6', async ({ page }) => {
    await expectGalleryRanking(page, 'final-6', 'gallery-ranking-forced-colors-final-6');
  });
});

// More contrast: the rank digits stay readable on their disc.
test.describe('Visual — ranking (UI gallery), more contrast', () => {
  test.use({ contrast: 'more' });

  test('ranking final-6', async ({ page }) => {
    await expectGalleryRanking(page, 'final-6', 'gallery-ranking-more-contrast-final-6');
  });
});

// WebKit draws the grid list, the hard-stop bar and the avatar corner badges itself.
test.describe('Visual — ranking (UI gallery), WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  for (const id of GALLERY_RANKING_CASES) {
    test(`ranking ${id}`, async ({ page }) => {
      await expectGalleryRanking(page, id, `gallery-ranking-webkit-iphone-${id}`);
    });
  }
});

// 设置 in WebKit with the 战绩 card: the game drop-down in the card's title row holds every game's
// name, and a row's control stays beside its title (动画帧率; WebKit ignores a float on a rendered
// legend).
appTest.describe('Visual — settings, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest('settings with statistics, WebKit', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await expectPage(app.page, 'settings-statistics-webkit-iphone', { avatars: true });
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
  });

  appTest('settings statistics game sheet, WebKit', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await openSelectSheet(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-stats-11-webkit-iphone', {
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  appTest('toolbox identity sheet with the most identities, WebKit', async ({ app }) => {
    appTest.setTimeout(120_000);
    const identities = await fillToolboxIdentitiesToMax(app.page);
    await expectSheetOpensOnPicked(identities);
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-toolbox-30-webkit-iphone', {
      randomText: 'hide',
      extent: 'viewport',
    });
  });
});

// The match history on iPhone WebKit (docs/DESIGN.md「历史对局」), on the B sample's data: the
// cards' tilted serif stamps, the recent form, a card held down and the tables' seat grids.
appTest.describe('Visual — match history, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest.use({ timezoneId: MATCH_TIME_ZONE });

  appTest('match history, avalon list and table, WebKit', async ({ app }) => {
    const { page } = app;
    const secondPage = Promise.withResolvers<void>();
    await routeAvalonHistory(page, secondPage.promise);
    await openMatchHistory(page, 'avalon');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('100'))).toContainText('梅林');
    await page.getByTestId(TESTIDS.matchHistoryMore).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => window.scrollTo(0, 0));
    // WebKit has no forced :active (holdPressed drives Chromium's DevTools protocol): the list
    // is captured at rest while the next page loads.
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-avalon-list-loading-webkit-iphone', { avatars: true });
    secondPage.resolve();
    await page.getByTestId(TESTIDS.matchHistoryEntry('100')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('好人获胜');
    await expectPage(page, 'match-history-avalon-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  appTest('match history, werewolf list and 12-seat table, WebKit', async ({ app }) => {
    const { page } = app;
    await routeWerewolfHistory(page);
    await openMatchHistory(page, 'werewolf');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('50'))).toContainText('预言家');
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-list-webkit-iphone', { avatars: true });
    await page.getByTestId(TESTIDS.matchHistoryEntry('50')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('匿名玩家');
    await expectPage(page, 'match-history-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
    await scrollMatchTableToEnd(page, 11);
    await expectPage(page, 'match-history-detail-end-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  appTest('match history, decrypto list and drawn table, WebKit', async ({ app }) => {
    const { page } = app;
    await routeDecryptoHistory(page);
    await openMatchHistory(page, 'decrypto');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('10'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-decrypto-list-webkit-iphone', { avatars: true });
    await page.getByTestId(TESTIDS.matchHistoryEntry('9')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('平局');
    await expectPage(page, 'match-history-decrypto-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });
});

appTest.describe('Visual — room menu, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest('room menu, werewolf ended, WebKit', async ({ app }) => {
    appTest.setTimeout(120_000);
    await enterWerewolfFixtureRoom(app.page, werewolfSheriffEndedFixture());
    await expectRoomMenu(app.page, 'webkit-iphone-werewolf-ended');
  });
});

/**
 * A pinned last row (components/pinnedEndRow.css) under WebKit, the iPhone WeChat web view's
 * engine, in a short window where its scroller scrolls: the row stays at the scroller's bottom
 * edge over the content.
 */
async function expectRowPinnedInScroller(scroller: Locator, row: Locator) {
  // Entrance motion (the zone slides in, the dialog scales in) moves both boxes; measure at rest.
  // Time-based animations only: the end fade runs on the scroller's scroll timeline, which never
  // finishes.
  await settleFiniteAnimations(scroller.page());
  const [scrollerBox, rowBox] = await Promise.all([scroller.boundingBox(), row.boundingBox()]);
  if (scrollerBox === null || rowBox === null)
    throw new Error('[FAIL-FAST] pinned row not laid out');
  const scrollable = await scroller.evaluate(
    (element) => element.scrollHeight > element.clientHeight,
  );
  expect(scrollable, 'the scroller to scroll in this window').toBe(true);
  const viewport = scroller.page().viewportSize();
  if (viewport === null) throw new Error('[FAIL-FAST] no viewport size');
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(scrollerBox.y + scrollerBox.height + 1);
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(viewport.height);
  expect(await row.evaluate((element) => getComputedStyle(element).position)).toBe('sticky');
}

/**
 * A scroller's bottom edge where content continues out of view: the top of its pinned row
 * (pinnedEndRow.css) or its own bottom (a shadow scroller, scrollEdge.css), with the shadow drawn
 * over the content just above it.
 */
type ScrollEdgeKind = 'pinned-row' | 'shadow-scroller';

async function readScrollEdge(scroller: Locator, kind: ScrollEdgeKind) {
  return scroller.evaluate((element, edgeKind) => {
    if (edgeKind === 'pinned-row') {
      const row = element.querySelector(':scope > .pinned-end-row');
      if (row === null) throw new Error('[FAIL-FAST] scroller has no pinned end row');
      const shadow = getComputedStyle(row, '::before');
      return {
        y: row.getBoundingClientRect().top,
        shadowSize: Number.parseFloat(shadow.blockSize),
        shadowOpacity: Number(shadow.opacity),
      };
    }
    if (!element.classList.contains('shadow-scroller')) {
      throw new Error('[FAIL-FAST] scroller is not a shadow scroller');
    }
    const shadow = getComputedStyle(element, '::after');
    return {
      y: element.getBoundingClientRect().top + element.clientTop + element.clientHeight,
      shadowSize: Number.parseFloat(shadow.blockSize),
      shadowOpacity: Number(shadow.opacity),
    };
  }, kind);
}

/**
 * While more lies below, a shadow lies over the scroller's edge (Modern Web Guidance
 * 「scrollability-affordance-hints」: a scroller bounded by fixed chrome takes a shadow); at the
 * end it is gone. Read in the engine under test: the shadow runs on a scroll timeline.
 */
async function expectEndShadowWhileMoreBelow(scroller: Locator, kind: ScrollEdgeKind) {
  const readOpacity = async () => (await readScrollEdge(scroller, kind)).shadowOpacity;
  expect(
    await scroller.evaluate((element) => element.scrollHeight > element.clientHeight),
    'the scroller to scroll in this window',
  ).toBe(true);
  await expect.poll(readOpacity, { message: 'the end shadow while more lies below' }).toBe(1);
  await scroller.evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  await expect.poll(readOpacity, { message: 'no shadow at the end' }).toBe(0);
  await scroller.evaluate((element) => element.scrollTo({ top: 0 }));
  await expect.poll(readOpacity).toBe(1);
}

/**
 * At rest the scroller ends under a whole unit (scrollEdge.ts `fitWholeUnits`): no unit crosses
 * its edge, so no half line or key frame shows, and the last unit shown ends just above the edge
 * (its shadow's reach and the scroller's padding), so no empty band stands where a unit lies past
 * it.
 */
async function expectEndsUnderWholeUnit(scroller: Locator, kind: ScrollEdgeKind) {
  const { y, shadowSize } = await readScrollEdge(scroller, kind);
  const units = await scroller.evaluate((element) => {
    element.scrollTo({ top: 0 });
    const style = getComputedStyle(element);
    return {
      overflows: element.scrollHeight > element.clientHeight,
      padding: element.querySelector(':scope > .pinned-end-row')
        ? 0
        : Number.parseFloat(style.paddingBlockEnd),
      boxes: [...element.querySelectorAll('.whole-unit')]
        .filter((unit) => unit.getClientRects().length > 0)
        .map((unit) => {
          const box = unit.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, name: unit.className };
        }),
    };
  });
  expect(units.overflows, 'the scroller to be cut in this window').toBe(true);
  const cut = units.boxes.filter((box) => box.top < y - 1 && box.bottom > y + 1);
  expect(cut, 'no whole unit crosses the edge').toEqual([]);
  const lastShown = Math.max(
    ...units.boxes.filter((box) => box.bottom <= y + 1).map((box) => box.bottom),
  );
  expect(lastShown, 'a whole unit shows above the edge').toBeGreaterThan(Number.NEGATIVE_INFINITY);
  expect(y - lastShown, 'no empty band above the edge').toBeLessThanOrEqual(
    shadowSize + units.padding + 2,
  );
}

/**
 * The block a screen is about (a status sentence, an instruction, the answer's cards) shows whole
 * and clear of the scroller's edge and of the shadow over it.
 */
async function expectClearOfScrollEdge(
  scroller: Locator,
  kind: ScrollEdgeKind,
  key: Locator,
  what: string,
) {
  const [edge, box, opacity] = await Promise.all([
    readScrollEdge(scroller, kind),
    key.boundingBox(),
    key.evaluate((element) => getComputedStyle(element).opacity),
  ]);
  if (box === null) throw new Error(`[FAIL-FAST] ${what} is not laid out`);
  const clearOf = edge.shadowOpacity > 0 ? edge.y - edge.shadowSize : edge.y;
  expect(opacity, `${what} is not faded`).toBe('1');
  expect(box.y + box.height, `${what} stays clear of the edge and its shadow`).toBeLessThanOrEqual(
    clearOf + 1,
  );
}

appTest.describe(
  'Visual — pinned keys in a short window, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    appTest.use({ viewport: { width: 844, height: 390 } });

    appTest('avalon vote dialog', async ({ app }) => {
      const { page } = app;
      // The ballot opens by itself for a seat that can still vote (AvalonRoomScreen.tsx).
      await enterFixtureRoom(page, 'avalon', avalonVoteFixture());
      const dialog = page.getByTestId(TESTIDS.avalonVoteModal);
      await expect(dialog).toBeVisible();
      await settleFiniteAnimations(page);
      // A compact-height window sets the cards beside the team (ChoiceDialogBody): the whole
      // dialog fits, its keys at its foot, and the cards, the answer, show whole above them.
      expect(
        await dialog.evaluate((element) => element.scrollHeight <= element.clientHeight),
        'the dialog fits the window',
      ).toBe(true);
      for (const card of [TESTIDS.avalonVoteApprove, TESTIDS.avalonVoteReject]) {
        await expectClearOfScrollEdge(dialog, 'pinned-row', dialog.getByTestId(card), card);
      }
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-avalon-vote-dialog__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    appTest('werewolf sheriff vote seats, lookup bar', async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeVisible();
      await expectRowPinnedInScroller(zone, zone.getByTestId(TESTIDS.roomActionZoneLookups));
      // The window is landscape: the seats split from the side column holding the zone, whose
      // vote key stays on screen above the pinned lookup bar.
      await expectSplitSeats(page, { seats: 12, columns: 4 });
      // The status sentence (the unvoted seats) takes its full height first; the host's keys,
      // second to the viewer's vote, lie past the zone's end (DESIGN.md Room arrangement).
      const information = page.getByTestId(TESTIDS.roomBoardInformation);
      expect(
        await information.evaluate((element) => element.scrollHeight <= element.clientHeight),
        'the status sentence fits its block',
      ).toBe(true);
      await expectClearOfScrollEdge(
        zone,
        'pinned-row',
        zone.getByTestId(TESTIDS.sheriffOpenVoteButton),
        'the vote key',
      );
      await expectEndsUnderWholeUnit(zone, 'pinned-row');
      await expectEndShadowWhileMoreBelow(zone, 'pinned-row');
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-sheriff-vote-seats__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    appTest('werewolf seer choosing, status card', async ({ app }) => {
      const { page } = app;
      await enterWerewolfNightFixtureRoom(page, werewolfSeerChoosingFixture());
      const zone = new RoomPage(page).actionZone;
      await expect(zone).toBeVisible();
      // The seer's two-line instruction shows whole in the status card, then the step's heading
      // and its hint; the zone ends under the last whole unit above the lookup bar.
      const information = page.getByTestId(TESTIDS.roomBoardInformation);
      await expectClearOfScrollEdge(
        information,
        'shadow-scroller',
        information.getByTestId(TESTIDS.actionMessage),
        'the instruction',
      );
      // The hint is the last whole unit above the edge (W2 sample): the zone ends under it.
      await expectEndsUnderWholeUnit(zone, 'pinned-row');
      const [edge, hintBottom] = await Promise.all([
        readScrollEdge(zone, 'pinned-row'),
        zone.evaluate((element) => {
          const hint = element.querySelector('.room-zone-hint');
          if (hint === null) throw new Error('[FAIL-FAST] the seer hint is not rendered');
          return hint.getBoundingClientRect().bottom;
        }),
      ]);
      expect(hintBottom, 'the hint above the edge').toBeLessThanOrEqual(edge.y + 1);
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-seer-choosing__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    appTest('avalon quest dialog', async ({ app }) => {
      const { page } = app;
      // The quest opens by itself for a team member (AvalonRoomScreen.tsx).
      await enterFixtureRoom(page, 'avalon', avalonQuestFixture());
      const dialog = page.getByTestId(TESTIDS.avalonQuestModal);
      await expect(dialog).toBeVisible();
      await settleFiniteAnimations(page);
      expect(
        await dialog.evaluate((element) => element.scrollHeight <= element.clientHeight),
        'the dialog fits the window',
      ).toBe(true);
      // No key row (the card answers, the quest settles on its own): the host, on the good side,
      // holds the success card only, and it shows whole in the dialog.
      await expect(dialog.getByTestId(TESTIDS.avalonQuestFail)).toHaveCount(0);
      const [frame, card] = await Promise.all([
        dialog.boundingBox(),
        dialog.getByTestId(TESTIDS.avalonQuestSuccess).boundingBox(),
      ]);
      if (frame === null || card === null) throw new Error('[FAIL-FAST] quest card not laid out');
      expect(card.y + card.height, 'the card inside the dialog').toBeLessThanOrEqual(
        frame.y + frame.height,
      );
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-avalon-quest-dialog__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    /**
     * A dialog closed, its step's key waits in the zone: the information gives way to it, ending
     * under its status sentence, and the key shows whole above the lookup bar.
     */
    for (const { name, game, fixture, dialogKey, closeDialog, zoneKey } of [
      {
        name: 'avalon vote dialog closed',
        game: 'avalon',
        fixture: avalonVoteFixture,
        dialogKey: TESTIDS.avalonVoteApprove,
        closeDialog: (page: Page) => page.getByTestId(TESTIDS.avalonVoteClose).click(),
        zoneKey: TESTIDS.avalonVoteOpen,
      },
      {
        name: 'secrethitler vote dialog closed',
        game: 'secrethitler',
        fixture: secrethitlerVotingFixture,
        dialogKey: TESTIDS.secrethitlerVoteYes,
        closeDialog: (page: Page) => page.keyboard.press('Escape'),
        zoneKey: TESTIDS.secrethitlerGameAction,
      },
    ] as const) {
      appTest(name, async ({ app }) => {
        const { page } = app;
        await enterFixtureRoom(page, game, fixture());
        await expect(page.getByTestId(dialogKey)).toBeVisible();
        await closeDialog(page);
        await expect(page.getByTestId(dialogKey)).toBeHidden();
        const zone = new RoomPage(page).actionZone;
        const information = page.getByTestId(TESTIDS.roomBoardInformation);
        await expectClearOfScrollEdge(
          zone,
          'pinned-row',
          zone.getByTestId(zoneKey),
          'the step key',
        );
        await expectEndsUnderWholeUnit(information, 'shadow-scroller');
        await page.mouse.move(0, 0);
        await expectPage(page, `webkit-iphone-${game}-vote-closed__844x390`, {
          avatars: true,
          extent: 'viewport',
          scrollDriven: true,
        });
      });
    }

    appTest('werewolf viewing, host section past the zone', async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, werewolfAvengerViewingFixture('first'));
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.roomViewIdentityButton)).toBeVisible();
      // The host's section does not fit: the zone ends under the viewer's key, no rule or empty
      // band under it.
      await expectEndsUnderWholeUnit(zone, 'shadow-scroller');
      await expectClearOfScrollEdge(
        zone,
        'shadow-scroller',
        zone.getByTestId(TESTIDS.roomViewIdentityButton),
        'the view key',
      );
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-viewing__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });
  },
);

appTest.describe(
  'Visual — docked zone in a short window, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    appTest.use({ viewport: { width: 320, height: 568 } });

    appTest('werewolf sheriff vote, host section past the zone', async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeVisible();
      // The docked zone ends under the vote key, the height the host's section would leave empty
      // going to the seats.
      await expectEndsUnderWholeUnit(zone, 'pinned-row');
      await expectClearOfScrollEdge(
        zone,
        'pinned-row',
        zone.getByTestId(TESTIDS.sheriffOpenVoteButton),
        'the vote key',
      );
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-sheriff-vote-docked__320x568', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });
  },
);

/**
 * Every whole term on the page (WholeTermsText: a 「quoted」 name, a seat's 「N号」) sits on one
 * line: no 「号」 starts a line on its own.
 */
async function expectWholeTermsUnbroken(page: Page) {
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll('.whole-term')]
      .filter((term) => term.getClientRects().length > 1)
      .map((term) => term.textContent),
  );
  expect(broken, 'terms broken across lines').toEqual([]);
}

/** Each seat tile's box on screen, in seat order. */
async function seatTileBoxes(page: Page) {
  const tiles = page.getByTestId(TESTIDS.roomSeatGrid).getByTestId(anySeatTestId(TESTIDS.seatTile));
  return tiles.evaluateAll((elements) =>
    elements.map((element) => {
      const { x, y, right, bottom } = element.getBoundingClientRect();
      return { x, y, right, bottom };
    }),
  );
}

/** The room header's and action zone's boxes, which the seats must stay clear of. */
async function roomFrameBoxes(page: Page) {
  const [header, zone] = await Promise.all([
    page.getByTestId(TESTIDS.roomHeader).boundingBox(),
    page.getByTestId(TESTIDS.roomActionZone).boundingBox(),
  ]);
  if (header === null || zone === null) {
    throw new Error('[FAIL-FAST] the room header or action zone is not laid out');
  }
  return { header, zone };
}

async function expectNoSeatNameCut(page: Page): Promise<void> {
  const cutNames = await page
    .getByTestId(TESTIDS.roomSeatGrid)
    .getByTestId(anySeatTestId(TESTIDS.seatNameRow))
    .evaluateAll(
      (rowsOfNames) =>
        rowsOfNames.filter((row) => {
          const name = row.querySelector('.seat-name');
          if (name === null) throw new Error('[FAIL-FAST] a seat name row has no name');
          return name.scrollWidth > name.clientWidth;
        }).length,
    );
  expect(cutNames, 'no seat name cut').toBe(0);
}

/**
 * The split room (RoomShell.css, docs/DESIGN.md「Room arrangement」): every seat sits whole on
 * screen without scrolling, below the header and before the side column, in `columns` columns
 * (RoomSeatBoard.tsx paneColumns), the last row never a lone seat; the side column's action
 * zone stands beside the seats, its first key on screen.
 */
async function expectSplitSeats(
  page: Page,
  { seats, columns }: { readonly seats: number; readonly columns: number },
): Promise<void> {
  await expect(
    page.getByTestId(TESTIDS.roomSeatGrid).getByTestId(anySeatTestId(TESTIDS.seatTile)),
  ).toHaveCount(seats);
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('[FAIL-FAST] no viewport size');
  const { header, zone } = await roomFrameBoxes(page);
  const boxes = await seatTileBoxes(page);
  for (const box of boxes) {
    expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
    expect(box.bottom).toBeLessThanOrEqual(viewport.height + 1);
    expect(box.right).toBeLessThanOrEqual(zone.x + 1);
  }
  expect(new Set(boxes.map((box) => Math.round(box.x))).size, 'columns').toBe(columns);
  const lastRow = boxes.filter(
    (box) => Math.round(box.y) === Math.round(boxes[boxes.length - 1]?.y ?? Number.NaN),
  );
  expect(lastRow.length === 1 && seats > 1, 'a lone seat on the last row').toBe(false);
  // The side column's zone stands whole in the window: it scrolls inside itself, never off screen.
  expect(zone.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(zone.y + zone.height, 'the action zone on screen').toBeLessThanOrEqual(
    viewport.height + 1,
  );
  await expectNoSeatNameCut(page);
}

const openWerewolfViewing12 = (page: Page) =>
  enterWerewolfFixtureRoom(page, werewolfAvengerViewingFixture('first'));

/** Landscape windows, which split the seat room (docs/DESIGN.md「Room arrangement」). */
const SPLIT_SEATS_CASES: readonly {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly seats: number;
  readonly columns: number;
  readonly open: (page: Page) => Promise<void>;
}[] = [
  {
    name: 'werewolf-viewing-12',
    viewport: { width: 806, height: 540 },
    seats: 12,
    columns: 4,
    open: openWerewolfViewing12,
  },
  {
    name: 'werewolf-night-seer-choosing',
    viewport: { width: 890, height: 580 },
    seats: 12,
    columns: 4,
    open: async (page) => {
      await enterWerewolfNightFixtureRoom(page, werewolfSeerChoosingFixture());
      await expect(page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    },
  },
  {
    name: 'avalon-nomination',
    viewport: { width: 806, height: 580 },
    seats: 5,
    columns: 3,
    open: async (page) => {
      await enterFixtureRoom(page, 'avalon', avalonNominationFixture());
    },
  },
];

for (const { name, viewport, seats, columns, open } of SPLIT_SEATS_CASES) {
  const size = `${viewport.width}x${viewport.height}`;
  appTest.describe(
    `Visual — split seat room ${size}, WebKit iPhone`,
    { tag: '@webkit-iphone' },
    () => {
      appTest.use({ viewport });

      appTest(`${name}, seats beside the side column`, async ({ app }) => {
        const { page } = app;
        await open(page);
        await expectSplitSeats(page, { seats, columns });
        await page.mouse.move(0, 0);
        await expectPage(page, `webkit-iphone-${name}-split__${size}`, {
          avatars: true,
          extent: 'viewport',
        });
      });
    },
  );
}

/**
 * A tall foldable window keeps the column (it is not landscape): the action zone docks under the
 * seats across the window's width.
 */
appTest.describe(
  'Visual — column seat room 669x868, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    appTest.use({ viewport: { width: 669, height: 868 } });

    appTest('werewolf-viewing-12, zone under the seats', async ({ app }) => {
      const { page } = app;
      await openWerewolfViewing12(page);
      const { zone } = await roomFrameBoxes(page);
      const boxes = await seatTileBoxes(page);
      const firstRow = boxes.filter((box) => Math.round(box.y) === Math.round(boxes[0]?.y ?? 0));
      expect(firstRow.length, 'the column board keeps five columns at this width').toBe(5);
      expect(Math.round(zone.x)).toBe(0);
      expect(Math.round(zone.width)).toBe(669);
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-viewing-12-column__669x868', {
        avatars: true,
        extent: 'viewport',
      });
    });
  },
);

/**
 * A canvas task in a landscape window (RoomTaskFrame.css): the canvas stands on the left at the
 * frame's height, the guess log and the composer in the side column beside it.
 */
appTest.describe(
  'Visual — split canvas task 806x540, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    appTest.use({ viewport: { width: 806, height: 540 } });

    appTest('drawguess answering, canvas beside the side column', async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture());
      const [canvas, header, aside, footer] = await Promise.all([
        page.getByTestId(TESTIDS.roomTaskFrameBody).boundingBox(),
        page.getByTestId(TESTIDS.roomTaskFrameHeader).boundingBox(),
        page.getByTestId(TESTIDS.roomTaskFrameAside).boundingBox(),
        page.getByTestId(TESTIDS.roomTaskFrameFooter).boundingBox(),
      ]);
      if (canvas === null || aside === null || footer === null) {
        throw new Error('[FAIL-FAST] the split canvas task is not laid out');
      }
      // The canvas spans the side column's height: from its top (the heading, or the guess log when
      // the heading is empty) to its footer's foot.
      expect(canvas.x + canvas.width).toBeLessThanOrEqual(aside.x + 1);
      expect(Math.round(canvas.y)).toBe(Math.round((header ?? aside).y));
      expect(Math.round(canvas.y + canvas.height)).toBe(Math.round(footer.y + footer.height));
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-drawguess-answering-split__806x540', {
        avatars: true,
        extent: 'viewport',
      });
    });
  },
);

/**
 * The column arrangement lets the canvas grow with the stage, the latest guesses peeking under
 * it; no guess log beside the canvas.
 */
for (const viewport of [
  { width: 840, height: 900 },
  { width: 768, height: 1024 },
] as const) {
  const size = `${viewport.width}x${viewport.height}`;
  appTest.describe(`Visual — DrawGuess answering, column ${size}`, { tag: '@viewports' }, () => {
    appTest.use({ viewport });
    for (const [state, fixture] of [
      ['empty', { numberOfPlayers: 10 }],
      [
        'eight-long-guesses',
        { numberOfPlayers: 10, wrongGuesses: DRAWGUESS_EIGHT_LONG_WRONG_GUESSES },
      ],
      // The worst case under the canvas: the latest guess from a thirty-character nickname,
      // itself a long guess.
      [
        'max-name-long-guess',
        {
          numberOfPlayers: 10,
          thirdPlayerName: DRAWGUESS_MAX_NAME,
          wrongGuesses: DRAWGUESS_EIGHT_LONG_WRONG_GUESSES.slice(0, 1),
        },
      ],
    ] as const) {
      appTest(`drawguess answering, ${state}, ${size}`, async ({ app }) => {
        const { page } = app;
        await enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture(fixture));
        await expect(page.getByTestId(TESTIDS.drawGuessTaskFrame)).toHaveAttribute(
          'data-arrangement',
          'column',
        );
        await expect(page.getByTestId(TESTIDS.drawGuessGuessPeek)).toBeVisible();
        await expect(page.getByTestId(TESTIDS.roomTaskFrameAside)).toHaveCount(0);
        await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawGuessDrawingCanvas));
        await page.mouse.move(0, 0);
        await expectPage(page, `drawguess-answering-${state}-column__${size}`, {
          avatars: true,
          extent: 'viewport',
        });
      });
    }
  });
}

/** The board picker's four categories in two rows of two at 320px wide, never three and one. */
async function expectCategoryTabsTwoByTwo(page: Page) {
  const top = async (category: TemplateCategory): Promise<number> => {
    const box = await page.getByTestId(TESTIDS.boardPickerCategoryTab(category)).boundingBox();
    if (box === null) throw new Error(`[FAIL-FAST] category tab ${category} not laid out`);
    return Math.round(box.y);
  };
  const [classic, advanced, special, thirdParty] = await Promise.all([
    top(TemplateCategory.Classic),
    top(TemplateCategory.Advanced),
    top(TemplateCategory.Special),
    top(TemplateCategory.ThirdParty),
  ]);
  expect(advanced).toBe(classic);
  expect(thirdParty).toBe(special);
  expect(special).toBeGreaterThan(classic);
}

appTest.describe('Visual — board picker at 320px, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  appTest.use({ viewport: { width: 320, height: 568 } });

  appTest('board picker categories', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    await new BoardPickerPage(page).waitForReady();
    await expectCategoryTabsTwoByTwo(page);
    await page.mouse.move(0, 0);
    await expectPage(page, 'webkit-iphone-werewolf-board-picker__320x568', {
      avatars: false,
      extent: 'viewport',
    });
  });

  appTest('room settings with the board picker pushed', async ({ app }) => {
    appTest.setTimeout(120_000);
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await config.clickCreate();
    await waitForRoomScreenReady(page, { entry: 'created' });
    await new RoomPage(page).openSettings();
    await config.waitForEditDialog();
    await config.clickTemplatePill();
    await boardPicker.waitForReady();
    await expectCategoryTabsTwoByTwo(page);
    await movePointerOffSheet(page);
    await expectPage(page, 'webkit-iphone-werewolf-room-settings-board-picker__320x568', {
      avatars: true,
      extent: 'viewport',
    });
  });
});

/**
 * The toast sonner lays out from the `--width` its toaster sets: above 600px wide it is that
 * card width, below it spans the window. A title folding to more than one line is the toast
 * squeezed to its padding (a document-wide @property registration of `--width` once stopped the
 * name inheriting, one character a line), so it fails here before the capture.
 */
async function expectToastTitleOnOneLine(toast: Locator): Promise<void> {
  const lines = await toast.evaluate((element) => {
    const title = element.querySelector('[data-title]');
    if (title === null) throw new Error('[FAIL-FAST] the toast has no sonner title');
    const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
    if (Number.isNaN(lineHeight)) {
      throw new Error('[FAIL-FAST] toast title line-height is not a length');
    }
    return Math.round(title.getBoundingClientRect().height / lineHeight);
  });
  expect(lines, 'the toast title must stay on one line').toBe(1);
}

/** The daily reward toast at two foldable widths above sonner's 600px break, and a phone below it. */
const TOAST_VIEWPORTS = [
  { width: 890, height: 626 },
  { width: 669, height: 868 },
  { width: 375, height: 667 },
] as const;

/**
 * The guess peek keeps a readable row: where it and the reaction chips do not fit side by side
 * (320px), the chips wrap below it at its end; wider, they share the row.
 */
async function expectReactionChipsBelowGuessPeek(page: Page): Promise<void> {
  const peek = await page.getByTestId(TESTIDS.drawGuessGuessPeek).boundingBox();
  const chips = await page.getByTestId(TESTIDS.drawingReactionChips).boundingBox();
  if (peek === null || chips === null) {
    throw new Error('[FAIL-FAST] the guess peek or the reaction chips are not laid out');
  }
  expect(chips.y).toBeGreaterThanOrEqual(peek.y + peek.height);
}

appTest.describe(
  'Visual — DrawGuess answering at 320px, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    appTest.use({ viewport: { width: 320, height: 568 } });

    for (const [state, wrongGuesses] of [
      ['empty', []],
      ['long guesses', DRAWGUESS_LONG_WRONG_GUESSES],
    ] as const) {
      appTest(`drawguess answering, ${state}`, async ({ app }) => {
        const { page } = app;
        await enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture({ wrongGuesses }));
        await expectReactionChipsBelowGuessPeek(page);
        await page.mouse.move(0, 0);
        await expectPage(
          page,
          `webkit-iphone-drawguess-answering-${state.replace(' ', '-')}__320x568`,
          { avatars: true, extent: 'viewport' },
        );
      });
    }
  },
);

appTest.describe('Visual — daily reward toast, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  for (const viewport of TOAST_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`;
    appTest.describe(size, () => {
      appTest.use({ viewport });

      appTest('daily reward toast', async ({ app }) => {
        const { page } = app;
        // Only a bound account claims the daily pack (useAutoClaimDailyReward.ts): binding the
        // guest makes the claim, and the reward arrives once the sign-up dialog has closed.
        await bindVisualAccount(page, 'visual-toast');
        const toast = page.getByTestId(TESTIDS.toast).filter({ hasText: '每日登录奖励' });
        await expect(toast).toBeVisible();
        // sonner holds its timer while the pointer is on the toast.
        await toast.hover();
        await expectToastTitleOnOneLine(toast);
        // The toast's rounded corners show the page behind it, where the account's email (random
        // each run) sits; it is hidden so only the toast is compared.
        await page.addStyleTag({
          content: `[data-testid="${TESTIDS.settingsEmail}"] { visibility: hidden; }`,
        });
        await expect(toast).toHaveScreenshot(`webkit-iphone-daily-reward-toast__${size}.png`, {
          animations: 'disabled',
        });
      });
    });
  }
});

/**
 * Window-size matrix (docs/DESIGN.md「Window classes」): the screens a window's height or a narrow
 * width can break, each shot at the sizes below as the screen shows it (`extent: 'viewport'`).
 * 390×844 is the `visual-390` project's own size, where these screens already have baselines.
 * Only the `visual-viewports` project runs these tests (playwright.visual.config.ts).
 */
const VIEWPORT_MATRIX = [
  { width: 320, height: 568 },
  { width: 466, height: 600 },
  { width: 700, height: 900 },
  { width: 806, height: 540 },
  { width: 890, height: 580 },
] as const;

interface ViewportScreen {
  readonly name: string;
  readonly avatars: boolean;
  readonly drawing?: { readonly frame: string; readonly canvas: string };
  readonly open: (page: Page) => Promise<void>;
}

/** A drawing keeps its 4:3 at every window size (features/drawing/components/drawingFit). */
async function expectDrawingAtFourThree(canvas: Locator) {
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('[FAIL-FAST] the drawing canvas is not laid out');
  // A pixel of rounding either way on each side.
  expect(Math.abs(box.width * 3 - box.height * 4)).toBeLessThanOrEqual(7);
}

/**
 * The room screens a window's arrangement changes (docs/DESIGN.md「Room arrangement」): the seat
 * rooms (seats beside the side column in a landscape window) and the canvas tasks (the canvas
 * beside it).
 */
const ROOM_ARRANGEMENT_SCREENS: readonly ViewportScreen[] = [
  {
    name: 'werewolf-viewing-12',
    avatars: true,
    open: (page) => enterWerewolfFixtureRoom(page, werewolfAvengerViewingFixture('first')),
  },
  {
    name: 'werewolf-night-seer-choosing',
    avatars: true,
    open: async (page) => {
      await enterWerewolfNightFixtureRoom(page, werewolfSeerChoosingFixture());
      await expect(page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    },
  },
  {
    // The vote stage's seats as the table sees them before anyone opens the ballot.
    name: 'werewolf-sheriff-vote-seats',
    avatars: true,
    open: async (page) => {
      await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
      await expect(
        new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton),
      ).toBeVisible();
    },
  },
  {
    // Five seats: three columns in the split pane, three and two.
    name: 'avalon-nomination',
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'avalon', avalonNominationFixture());
    },
  },
  {
    name: 'drawguess-answering',
    drawing: { frame: TESTIDS.drawGuessTaskFrame, canvas: TESTIDS.drawGuessDrawingCanvas },
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'drawguess', drawGuessAnsweringFixture());
      await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawGuessDrawingCanvas));
    },
  },
  {
    name: 'pictionary-draw',
    drawing: { frame: TESTIDS.pictionaryStageFrame, canvas: TESTIDS.pictionaryDrawingCanvas },
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'pictionary', pictionaryScreenFixture('draw'));
      await expectDrawingAtFourThree(page.getByTestId(TESTIDS.pictionaryDrawingCanvas));
    },
  },
  {
    name: 'drawbluff-drawing',
    drawing: { frame: TESTIDS.drawbluffDrawingTask, canvas: TESTIDS.drawbluffCanvas },
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'drawbluff', drawbluffScreenFixture('drawing'));
      await expect(page.getByTestId(TESTIDS.drawbluffDrawingTask)).toBeVisible();
      await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawbluffCanvas));
    },
  },
];

const VIEWPORT_SCREENS: readonly ViewportScreen[] = [
  ...ROOM_ARRANGEMENT_SCREENS,
  {
    name: 'werewolf-sheriff-vote-dialog',
    avatars: true,
    open: async (page) => {
      await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
      await new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton).click();
      await expect(page.getByTestId(TESTIDS.sheriffVoteDialog)).toBeVisible();
    },
  },
  {
    name: 'undercover-viewing',
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(
        page,
        'undercover',
        undercoverViewingFixture('civilian', UNDERCOVER_TEST_WORD_PAIR),
      );
    },
  },
  {
    name: 'fibking-viewing',
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'fibking', fibkingViewingFixture());
    },
  },
  {
    name: 'avalon-vote-dialog',
    avatars: true,
    open: async (page) => {
      // The ballot opens by itself for a seat that can still vote (AvalonRoomScreen.tsx).
      await enterFixtureRoom(page, 'avalon', avalonVoteFixture());
      await expect(page.getByTestId(TESTIDS.avalonVoteModal)).toBeVisible();
    },
  },
  {
    name: 'secrethitler-vote-dialog',
    avatars: true,
    open: async (page) => {
      await enterFixtureRoom(page, 'secrethitler', secrethitlerVotingFixture());
      await expect(page.getByTestId(TESTIDS.secrethitlerVoteYes)).toBeVisible();
    },
  },
  {
    name: 'reveal-werewolf-avenger-first',
    avatars: false,
    open: async (page) => {
      await enterWerewolfFixtureRoom(page, werewolfAvengerViewingFixture('first'));
      await openIdentityReveal(page, '查看身份？', TESTIDS.roleCardModal);
    },
  },
  {
    name: 'werewolf-board-picker',
    avatars: false,
    open: async (page) => {
      await startRoomCreation(page, 'werewolf');
      await new BoardPickerPage(page).waitForReady();
    },
  },
  {
    name: 'unlocks',
    avatars: true,
    open: async (page) => {
      await gotoWithRetry(page, '/unlocks');
      await expect(page.getByTestId(TESTIDS.unlocksScreen)).toBeVisible();
    },
  },
  {
    name: 'shard-exchange',
    avatars: true,
    open: async (page) => {
      await gotoWithRetry(page, '/shard-exchange');
      await expect(page.getByTestId(TESTIDS.shardExchangeScreen)).toBeVisible();
      await expect(page.getByTestId(TESTIDS.shardExchangeGrid)).toBeVisible();
    },
  },
  {
    name: 'appearance',
    avatars: true,
    open: async (page) => {
      await gotoWithRetry(page, '/appearance');
      await expect(page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    },
  },
  {
    name: 'home',
    avatars: true,
    open: (page) => expectPinnedHomeHero(page),
  },
  {
    name: 'game-picker-entry',
    avatars: false,
    open: async (page) => {
      await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
      await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    },
  },
];

// Keep representative screenshots. Exercise intermediate sizes on the same mounted room.
const ROOM_ARRANGEMENT_MATRIX = [
  { width: 844, height: 390 },
  { width: 1024, height: 768 },
  { width: 840, height: 900 },
] as const;

appTest.describe('Visual — resize a live room', { tag: '@viewports' }, () => {
  for (const screen of ROOM_ARRANGEMENT_SCREENS) {
    appTest(`${screen.name} keeps content and controls in bounds`, async ({ app }) => {
      const { page } = app;
      await screen.open(page);
      for (const [width, height, arrangement] of [
        [806, 580, 'split'],
        [669, 868, 'column'],
        [890, 626, 'split'],
        [753, 917, 'column'],
        [640, 456, 'split'],
        [390, 844, 'column'],
      ] as const) {
        await appTest.step(`${width}x${height}`, async () => {
          await page.setViewportSize({ width, height });
          const frame = page.getByTestId(screen.drawing?.frame ?? TESTIDS.roomContent);
          await expect(frame).toHaveAttribute('data-arrangement', arrangement);
          expect(
            await frame.evaluate((box) => box.scrollWidth - box.clientWidth),
          ).toBeLessThanOrEqual(1);
          await expectWholeTermsUnbroken(page);
          if (screen.drawing) {
            const canvas = page.getByTestId(screen.drawing.canvas);
            await expectDrawingAtFourThree(canvas);
            await expect(canvas).toBeInViewport({ ratio: 1 });
            await expect(page.getByTestId(TESTIDS.roomTaskFrameFooter)).toBeInViewport({
              ratio: 1,
            });
          } else {
            const boxes = await seatTileBoxes(page);
            expect(boxes.length).toBeGreaterThan(0);
            for (const [index, box] of boxes.entries()) {
              expect(box.x).toBeGreaterThanOrEqual(0);
              expect(box.right).toBeLessThanOrEqual(width);
              expect(box.right - box.x).toBeGreaterThanOrEqual(44);
              expect(
                boxes
                  .slice(index + 1)
                  .some(
                    (other) =>
                      box.x < other.right &&
                      box.right > other.x &&
                      box.y < other.bottom &&
                      box.bottom > other.y,
                  ),
                'overlapping seats',
              ).toBe(false);
            }
            await expect(page.getByTestId(TESTIDS.roomActionZone)).toBeInViewport();
          }
        });
      }
    });
  }
});

for (const viewport of ROOM_ARRANGEMENT_MATRIX) {
  const size = `${viewport.width}x${viewport.height}`;
  appTest.describe(`Visual — room arrangement ${size}`, { tag: '@viewports' }, () => {
    appTest.use({ viewport });
    for (const screen of ROOM_ARRANGEMENT_SCREENS) {
      appTest(`${screen.name} at ${size}`, async ({ app }) => {
        const { page } = app;
        await screen.open(page);
        await expectWholeTermsUnbroken(page);
        await page.mouse.move(0, 0);
        await expectPage(page, `${screen.name}__${size}`, {
          avatars: screen.avatars,
          extent: 'viewport',
          // The side column's scroll shadows run on scroll timelines.
          scrollDriven: true,
        });
      });
    }
  });
}

/** The gallery's sheet, picker and centred panel (docs/DESIGN.md「浮层」) at each size. */
const VIEWPORT_GALLERY_OVERLAYS = ['decision', 'picker', 'panel'] as const;

for (const viewport of VIEWPORT_MATRIX) {
  const size = `${viewport.width}x${viewport.height}`;
  appTest.describe(`Visual — window ${size}`, { tag: '@viewports' }, () => {
    appTest.use({ viewport });
    for (const screen of VIEWPORT_SCREENS) {
      appTest(`${screen.name} at ${size}`, async ({ app }) => {
        const { page } = app;
        await screen.open(page);
        await page.mouse.move(0, 0);
        await expectPage(page, `${screen.name}__${size}`, {
          avatars: screen.avatars,
          extent: 'viewport',
          // A room's scroll shadows run on scroll timelines.
          scrollDriven: ROOM_ARRANGEMENT_SCREENS.includes(screen),
        });
      });
    }
  });

  test.describe(`Visual — UI gallery, window ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    test.beforeEach(async ({ page }) => {
      await suppressVersionAnnouncement(page);
      await gotoWithRetry(page, '/__bench/ui');
      await expect(page.getByTestId(TESTIDS.uiGalleryRoot)).toBeVisible();
    });
    for (const overlay of VIEWPORT_GALLERY_OVERLAYS) {
      test(`gallery overlay ${overlay} at ${size}`, async ({ page }) => {
        await page.getByTestId(TESTIDS.uiGalleryTarget(`overlay-${overlay}`)).click();
        await expect(page.getByTestId(TESTIDS.uiGalleryOverlay(overlay))).toBeVisible();
        await movePointerOffSheet(page);
        await expect(page).toHaveScreenshot(`gallery-overlay-${overlay}__${size}.png`);
      });
    }
  });
}
