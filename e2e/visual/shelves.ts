import { type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { waitForPageChange } from '../helpers/waits';

/**
 * Every game box on the page stands on its shelf: its picture loaded, inside its slot and centred
 * across it (a box alone on a shelf of two or three columns stands at its share of the shelf,
 * GameCabinet.css), its foot on the board's top edge. An entry box's picture fills its box
 * (`object-fit: contain`, standing at its foot), so its element's box is checked.
 */
export async function expectGameBoxesStandOnShelves(page: Page): Promise<void> {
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
export async function setRootTextScale(page: Page, percent: number): Promise<void> {
  await page.evaluate((scale) => {
    document.documentElement.style.fontSize = `${scale}%`;
  }, percent);
}

/** How many boxes stand on a tier page's last shelf's first row at the current width. */
export async function shelfColumns(page: Page, tier: 'main' | 'mini'): Promise<number> {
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
export async function expectHeroOutranksHalves(page: Page): Promise<void> {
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
export async function expectScrolledBoxClearsHeader(page: Page, box: Locator): Promise<void> {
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
export async function expectGameBoxSizesMatchLayout(page: Page): Promise<void> {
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
