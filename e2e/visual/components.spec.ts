import AxeBuilder from '@axe-core/playwright';
import { type Locator, type Page } from '@playwright/test';

import {
  GALLERY_OVERLAY_KEYS,
  GALLERY_RANKING_CASES,
  GALLERY_ROOM_MENU_BLOCKS,
} from '../../packages/web/src/routes/bench/galleryCases';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { suppressVersionAnnouncement } from '../helpers/home';
import { pressPromptButton } from '../helpers/prompts';
import { gotoWithRetry } from '../helpers/ui';
import { RoomPage } from '../pages/RoomPage';
import { expectAvatarShapes, expectPageArtDecoded } from './avatarShapeProbe';
import {
  expectHeldKeysReadable,
  expectInlineScrollerFades,
  expectPage,
  holdPressed,
  movePointerOffSheet,
  openEveryFold,
  pressKeysIn,
  test,
} from './capture';
import { openSelectSheet, selectRowsOf } from './pageFlows';
import { expectMenuSheet } from './roomFlows';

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
  for (const { overlay } of GALLERY_OVERLAY_KEYS) {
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
 * 4 the trailing group wraps below the leading chip, flush left. The menu and roster keys
 * keep independent targets, even with a controlled seat.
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
  if (layout.fit === 4) {
    expect(layout.trail.top, 'the trailing group wraps').toBeGreaterThan(layout.lead.top);
    expect(layout.trail.left, 'the wrapped group starts flush left').toBe(layout.rowLeft);
  }
  if (takeover) {
    await expect(page.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName(
      '菜单，正在接管 3 号位',
    );
    const menu = await centreOf(page.getByTestId(TESTIDS.roomMenuButton));
    const roster = await centreOf(page.getByTestId(TESTIDS.roomStageRosterChip));
    expect(Math.hypot(menu.x - roster.x, menu.y - roster.y)).toBeGreaterThanOrEqual(44);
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
  if (game === 'decrypto') {
    const marks = page.getByTestId(TESTIDS.roomStageHud);
    await expect
      .poll(
        () =>
          marks.evaluate((hud) => {
            const segments = Array.from(hud.querySelectorAll('.decrypto-round-marks > span'));
            const key = hud.querySelector('.decrypto-battle-key');
            if (!key || segments.length !== 8)
              throw new Error('Expected eight round marks and the battle key');
            const left = key.getBoundingClientRect().left;
            return segments.every((segment) => {
              const rect = segment.getBoundingClientRect();
              return rect.width > 0 && rect.right < left;
            });
          }),
        { message: 'All eight progress segments precede 战况 without touching it' },
      )
      .toBe(true);
  }
  await page.mouse.move(0, 0);
}

const STAGE_HUD_DECRYPTO_WIDTHS = [390, 375, 360] as const;

/**
 * Decrypto's HUD at the 390px design width stays one row (docs/room-stage-layout-design.md):
 * taking over a seat cannot change the stage's available width.
 */
function expectDecryptoHudSingleRowAt390(
  layout: StageHudLayout,
  { takeover }: { readonly takeover: boolean },
) {
  if (takeover) expect(layout.fit, '390px with a controlled seat').toBe(0);
  else expect(layout.fit, '390px on the own seat').toBe(0);
}

const STAGE_HUD_SPOTMATCH_FEEDBACK = ['idle', 'success', 'wrong', 'longest'] as const;

/**
 * The shared stage HUD (UI gallery, `/__bench/ui/stage-hud/<game>`): Decrypto at each width and
 * Spot-match in each feedback state, with and without a controlled seat (a takeover a real room
 * shows only after reading the bot's private view).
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

  test('stage HUD spotmatch, takeover, longest, 360px', async ({ page }) => {
    await openStageHudGallery(page, 'spotmatch', 360, 'takeover=1&feedback=longest');
    await expectStageHudLayout(page, { takeover: true });
    await expectPage(page, 'gallery-stage-hud-spotmatch-takeover-longest-360');
  });

  test('stage HUD decrypto, switch and release bots with an icon-only menu, narrow', async ({
    page,
  }) => {
    await openStageHudGallery(page, 'decrypto', 360, 'takeover=0');
    await expectStageHudLayout(page, { takeover: false });
    const menu = page.getByTestId(TESTIDS.roomMenuButton);
    await expect(menu).toHaveAccessibleName('菜单');
    await expect(menu).toHaveText('');
    await expect(menu).toBeInViewport({ ratio: 1 });
    const room = new RoomPage(page);
    await room.controlBot(2);
    await expect((await room.openMenu()).getByTestId(TESTIDS.roomBotEntry)).toContainText(
      '正在接管 3 号',
    );
    await room.controlBot(3);
    await expect((await room.openMenu()).getByTestId(TESTIDS.roomBotEntry)).toContainText(
      '正在接管 4 号',
    );
    await room.controlBot(null);
    await expect((await room.openMenu()).getByTestId(TESTIDS.roomBotEntry)).toContainText(
      '机器人接管',
    );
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
