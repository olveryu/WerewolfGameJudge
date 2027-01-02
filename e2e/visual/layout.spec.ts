import { type Locator, type Page } from '@playwright/test';

import { TemplateCategory } from '../../packages/game-engine/src/games/werewolf/public';
import { werewolfSeerChoosingFixture } from '../../packages/web/preview/room-fixtures';
import { roomReference } from '../../packages/web/preview/roomReferences';
import { USER_SETTINGS_KEY } from '../../packages/web/src/config/storageKeys';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { startRoomCreation } from '../helpers/home';
import { probeTargets } from '../helpers/reachability';
import { anySeatTestId } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { RoomPage } from '../pages/RoomPage';
import {
  expectBookmarkToggle,
  expectDrawingAtFourThree,
  expectFirstBallotHeading,
  expectPage,
  seatTileBoxes,
  settleFiniteAnimations,
  stableGeometry,
  test,
} from './capture';
import { bindVisualAccount } from './pageFlows';
import { enterWerewolfFixtureRoom, enterWerewolfNightFixtureRoom } from './roomFlows';
import { enterFixtureRoom } from './roomScene';

/** Use one real track rather than a shuffled playlist for both seer layout captures. */
async function openSeerChoosing(page: Page) {
  await page.evaluate((key) => {
    const settings: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!settings || typeof settings !== 'object' || Array.isArray(settings))
      throw new Error('Invalid visual account settings');
    localStorage.setItem(key, JSON.stringify({ ...settings, bgmTrack: 'theGodfatherWaltz' }));
  }, prefixedStorageKey(USER_SETTINGS_KEY));
  await enterWerewolfNightFixtureRoom(page, werewolfSeerChoosingFixture());
  await expect(page.getByTestId(TESTIDS.bgmToggleButton)).toHaveAccessibleName('暂停音乐');
}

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
  const viewport = scroller.page().viewportSize();
  if (viewport === null) throw new Error('[FAIL-FAST] no viewport size');
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(scrollerBox.y + scrollerBox.height + 1);
  expect(rowBox.y + rowBox.height).toBeLessThanOrEqual(viewport.height);
  await scroller.evaluate((element) =>
    element.scrollTo({ top: element.scrollHeight, behavior: 'instant' }),
  );
  await expect(row).toBeInViewport({ ratio: 1 });
  expect((await row.boundingBox())?.y).toBeCloseTo(rowBox.y, 0);
  await scroller.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
}

/**
 * A scroller's bottom edge where content continues out of view: the top of its pinned row
 * (pinnedEndRow.css) or its own bottom (a shadow scroller, scrollEdge.css), with the shadow drawn
 * over the content just above it.
 */
type ScrollEdgeKind = 'pinned-row' | 'shadow-scroller';

async function readScrollEdge(scroller: Locator, kind: ScrollEdgeKind) {
  return scroller.evaluate((element, edgeKind) => {
    const row =
      edgeKind === 'pinned-row'
        ? element.querySelector(
            ':scope > .pinned-end-row, :scope > .room-zone-answer > .pinned-end-row',
          )
        : null;
    if (edgeKind === 'pinned-row' && !row)
      throw new Error('[FAIL-FAST] scroller has no pinned end row');
    if (!row && !element.classList.contains('shadow-scroller')) {
      throw new Error('[FAIL-FAST] scroller is not a shadow scroller');
    }
    const shadow = row ? getComputedStyle(row, '::before') : getComputedStyle(element, '::after');
    return {
      y: row
        ? row.getBoundingClientRect().top
        : element.getBoundingClientRect().top + element.clientTop + element.clientHeight,
      shadowSize: Number.parseFloat(shadow.blockSize),
      shadowOpacity: Number(shadow.opacity),
      scrollTop: element.scrollTop,
      overflows: element.scrollHeight > element.clientHeight,
      padding: row ? 0 : Number.parseFloat(getComputedStyle(element).paddingBlockEnd),
      boxes: [...element.querySelectorAll('.whole-unit')]
        .filter((unit) => unit.getClientRects().length > 0)
        .map((unit) => {
          const box = unit.getBoundingClientRect();
          return { top: box.top, bottom: box.bottom, name: unit.className };
        }),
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
  if (!(await scroller.evaluate((element) => element.scrollHeight > element.clientHeight))) {
    await expect.poll(readOpacity).toBe(0);
    return;
  }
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
  await scroller.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
  const units = await stableGeometry(scroller.page(), () => readScrollEdge(scroller, kind));
  const { y, shadowSize } = units;
  expect(units.scrollTop).toBe(0);
  if (!units.overflows) return;
  expect(units.boxes.length).toBeGreaterThan(0);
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
  const [edge, box, readable] = await Promise.all([
    readScrollEdge(scroller, kind),
    key.boundingBox(),
    key.evaluate((element) =>
      element.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    ),
  ]);
  if (box === null) throw new Error(`[FAIL-FAST] ${what} is not laid out`);
  const clearOf = edge.shadowOpacity > 0 ? edge.y - edge.shadowSize : edge.y;
  expect(readable, `${what} is visible`).toBe(true);
  await expect(key).toBeInViewport({ ratio: 1 });
  expect(box.y + box.height, `${what} stays clear of the edge and its shadow`).toBeLessThanOrEqual(
    clearOf + 1,
  );
}

/** A resize can start overflowing before the room has fitted the last whole unit. */
async function expectShortZone(zone: Locator, kind: ScrollEdgeKind) {
  await zone.page().setViewportSize({ width: 800, height: 360 });
  await settleFiniteAnimations(zone.page());
  await expectEndsUnderWholeUnit(zone, kind);
}

/** A scrollable zone is valid only if its actions clear the pinned row at both heights. */
async function expectZoneAfterResize(zone: Locator, lastKey: Locator) {
  for (const viewport of [
    { width: 800, height: 360 },
    { width: 844, height: 390 },
  ]) {
    await zone.page().setViewportSize(viewport);
    await settleFiniteAnimations(zone.page());
    await expect(lastKey).toBeVisible();
    await stableGeometry(zone.page(), () =>
      zone.evaluate((element) =>
        [...element.querySelectorAll('button')].map((button) => {
          const { x, y, width, height } = button.getBoundingClientRect();
          return { x, y, width, height };
        }),
      ),
    );
    const buttons = await zone.evaluateHandle((element) =>
      [...element.querySelectorAll('button')].filter((node) => node.checkVisibility()),
    );
    expect(await buttons.evaluate((nodes) => nodes.length)).toBeGreaterThan(0);
    expect(await buttons.evaluate(probeTargets, true), `zone at ${viewport.height}`).toEqual([]);
    await buttons.dispose();
  }
}

test.describe(
  'Visual — pinned keys in a short window, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 844, height: 390 } });

    test('avalon vote dialog', async ({ app }) => {
      const { page } = app;
      // The ballot opens by itself for a seat that can still vote (AvalonRoomScreen.tsx).
      await enterFixtureRoom(page, 'avalon', roomReference('avalon', 'ref-vote'));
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
      await expectPage(page, 'webkit-iphone-avalon-vote-dialog-844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    test('werewolf sheriff vote seats, lookup bar', async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-sheriff'));
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeVisible();
      await expectRowPinnedInScroller(zone, zone.getByTestId(TESTIDS.roomActionZoneLookups));
      await expectReachableSeats(page, 12);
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
      await expectPage(page, 'webkit-iphone-werewolf-sheriff-vote-seats-844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
      await expectFirstBallotHeading(page);
      await expectBookmarkToggle(page, false);
    });

    test('werewolf seer choosing, status card', async ({ app }) => {
      const { page } = app;
      await openSeerChoosing(page);
      const zone = new RoomPage(page).actionZone;
      await expect(zone).toBeVisible();
      // The instruction stays clear of the status card's edge at the capture height.
      const information = page.getByTestId(TESTIDS.roomBoardInformation);
      await expectClearOfScrollEdge(
        information,
        'shadow-scroller',
        information.getByTestId(TESTIDS.actionMessage),
        'the instruction',
      );
      await expectShortZone(zone, 'pinned-row');
      await expectRowPinnedInScroller(zone, zone.getByTestId(TESTIDS.roomActionZoneLookups));
      const [edge, hintBottom] = await Promise.all([
        readScrollEdge(zone, 'pinned-row'),
        zone.evaluate((element) => {
          const hint = element.querySelector('.room-zone-hint');
          if (hint === null) throw new Error('[FAIL-FAST] the seer hint is not rendered');
          return hint.getBoundingClientRect().bottom;
        }),
      ]);
      expect(hintBottom, 'the hint above the edge').toBeLessThanOrEqual(edge.y + 1);
      const skip = zone.getByTestId(TESTIDS.stepInteractionButton('$skip'));
      await expectEndsUnderWholeUnit(information, 'shadow-scroller');
      await information.evaluate((node) =>
        node.scrollTo({ top: node.scrollHeight, behavior: 'instant' }),
      );
      await expectClearOfScrollEdge(
        information,
        'shadow-scroller',
        information.getByTestId(TESTIDS.actionMessage),
        'the scrolled instruction',
      );
      await information.evaluate((node) => node.scrollTo({ top: 0, behavior: 'instant' }));
      await skip.scrollIntoViewIfNeeded();
      await expect(skip).toBeInViewport({ ratio: 1 });
      const bounds = await skip.evaluate((key) => {
        const parent = key.closest('[data-pinned-end-scroller]');
        const pinned = parent?.querySelector(':scope > .pinned-end-row');
        if (!parent || !pinned) throw new Error('Missing action scroller or lookup bar');
        const box = key.getBoundingClientRect();
        return {
          height: box.height,
          top: box.top - parent.getBoundingClientRect().top - parent.clientTop,
          bottom: pinned.getBoundingClientRect().top - box.bottom,
        };
      });
      expect(bounds.height).toBeGreaterThanOrEqual(56);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeGreaterThanOrEqual(0);
      await skip.tap({ trial: true });
      await expectZoneAfterResize(zone, skip);
      await expectClearOfScrollEdge(zone, 'pinned-row', skip, 'the skip key');
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-seer-choosing-844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    test('avalon quest dialog', async ({ app }) => {
      const { page } = app;
      // The quest opens by itself for a team member (AvalonRoomScreen.tsx).
      await enterFixtureRoom(page, 'avalon', roomReference('avalon', 'ref-quest'));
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
      await expectPage(page, 'webkit-iphone-avalon-quest-dialog-844x390', {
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
        fixture: () => roomReference('avalon', 'ref-vote'),
        dialogKey: TESTIDS.avalonVoteApprove,
        closeDialog: (page: Page) => page.getByTestId(TESTIDS.avalonVoteClose).click(),
        zoneKey: TESTIDS.avalonVoteOpen,
      },
      {
        name: 'secrethitler vote dialog closed',
        game: 'secrethitler',
        fixture: () => roomReference('secrethitler', 'ref-voting'),
        dialogKey: TESTIDS.secrethitlerVoteYes,
        closeDialog: (page: Page) => page.keyboard.press('Escape'),
        zoneKey: TESTIDS.secrethitlerGameAction,
      },
    ] as const) {
      test(name, async ({ app }) => {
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
        await expectPage(page, `webkit-iphone-${game}-vote-closed-844x390`, {
          avatars: true,
          extent: 'viewport',
          scrollDriven: true,
        });
      });
    }

    test('werewolf viewing, host section past the zone in a shorter window', async ({ app }) => {
      const { page } = app;
      // Measure whole units at rest, not during the zone's entrance translation.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-first'));
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.roomViewIdentityButton)).toBeVisible();
      await expectShortZone(zone, 'shadow-scroller');
      await expectClearOfScrollEdge(
        zone,
        'shadow-scroller',
        zone.getByTestId(TESTIDS.roomViewIdentityButton),
        'the view key',
      );
      const start = zone.getByTestId(TESTIDS.startGameButton);
      await expectZoneAfterResize(zone, start);
      await expect(start).toBeDisabled();
      await expectClearOfScrollEdge(
        zone,
        'shadow-scroller',
        zone.getByTestId(TESTIDS.roomViewIdentityButton),
        'the view key',
      );
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-viewing-844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });
  },
);

test.describe('Visual — docked zone in portrait, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('werewolf sheriff vote fits naturally and ends under a whole unit when constrained', async ({
    app,
  }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-sheriff'));
    const zone = new RoomPage(page).actionZone;
    await expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeVisible();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await expect.poll(() => zone.evaluate((element) => element.scrollTop)).toBe(0);
    await settleFiniteAnimations(page);
    expect(await zone.evaluate((node) => node.scrollHeight - node.clientHeight)).toBe(0);
    await page.setViewportSize({ width: 360, height: 390 });
    await expect
      .poll(() => zone.evaluate((node) => node.scrollHeight > node.clientHeight))
      .toBe(true);
    await expectRowPinnedInScroller(zone, zone.getByTestId(TESTIDS.roomActionZoneLookups));
    await expectEndsUnderWholeUnit(zone, 'pinned-row');
    await expectClearOfScrollEdge(
      zone,
      'pinned-row',
      zone.getByTestId(TESTIDS.sheriffOpenVoteButton),
      'the vote key',
    );
    await zone.getByTestId(TESTIDS.sheriffOpenVoteButton).tap({ trial: true });
  });
});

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

async function expectReachableSeats(page: Page, seats: number): Promise<void> {
  await expect(
    page.getByTestId(TESTIDS.roomSeatGrid).getByTestId(anySeatTestId(TESTIDS.seatTile)),
  ).toHaveCount(seats);
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('[FAIL-FAST] no viewport size');
  // The zone enters with a vertical translation. Measure the same settled layout we capture.
  await settleFiniteAnimations(page);
  const { header, zone } = await roomFrameBoxes(page);
  const boxes = await seatTileBoxes(page);
  for (const [index, box] of boxes.entries()) {
    expect(
      boxes
        .slice(index + 1)
        .filter(
          (other) =>
            box.x < other.right &&
            box.right > other.x &&
            box.y < other.bottom &&
            box.bottom > other.y,
        ),
      'overlapping seats',
    ).toEqual([]);
  }
  const targets = page
    .getByTestId(TESTIDS.roomSeatGrid)
    .getByTestId(anySeatTestId(TESTIDS.seatTilePressable));
  await expect(targets).toHaveCount(seats);
  await expect.poll(() => targets.evaluateAll(probeTargets, false)).toEqual([]);
  await expect(page.getByTestId(TESTIDS.roomActionZone)).toBeInViewport({ ratio: 1 });
  expect(zone.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
  expect(zone.y + zone.height, 'the action zone on screen').toBeLessThanOrEqual(
    viewport.height + 1,
  );
  await expectNoSeatNameCut(page);
}

const openWerewolfViewing12 = (page: Page) =>
  enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-first'));

/** Landscape seats must remain reachable regardless of the chosen arrangement. */
const SPLIT_SEATS_CASES: readonly {
  readonly name: string;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly seats: number;
  readonly open: (page: Page) => Promise<void>;
}[] = [
  {
    name: 'werewolf-viewing-12',
    viewport: { width: 844, height: 390 },
    seats: 12,
    open: openWerewolfViewing12,
  },
  {
    name: 'werewolf-night-seer-choosing',
    viewport: { width: 844, height: 390 },
    seats: 12,
    open: async (page) => {
      await openSeerChoosing(page);
      await expect(page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    },
  },
  {
    name: 'avalon-nomination',
    viewport: { width: 806, height: 580 },
    seats: 5,
    open: async (page) => {
      await enterFixtureRoom(page, 'avalon', roomReference('avalon', 'ref-nomination'));
    },
  },
];

for (const { name, viewport, seats, open } of SPLIT_SEATS_CASES) {
  const size = `${viewport.width}x${viewport.height}`;
  test.describe(
    `Visual — split seat room ${size}, WebKit iPhone`,
    { tag: '@webkit-iphone' },
    () => {
      test.use({ viewport });

      test(`${name}, reachable seats and actions`, async ({ app }) => {
        const { page } = app;
        await open(page);
        await expectReachableSeats(page, seats);
        if (name === 'avalon-nomination') {
          await page.mouse.move(0, 0);
          await expectPage(page, `webkit-iphone-${name}-split-${size}`, {
            avatars: true,
            extent: 'viewport',
          });
        }
      });
    },
  );
}

test.describe('Layout — portrait tablet, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 768, height: 1024 } });

  test('werewolf-viewing-12, reachable seats and actions', async ({ app }) => {
    const { page } = app;
    await openWerewolfViewing12(page);
    await expectReachableSeats(page, 12);
  });
});

/**
 * A canvas task in a landscape window (RoomTaskFrame.css): the canvas stands on the left at the
 * frame's height, the guess log and the composer in the side column beside it.
 */
test.describe('Layout — landscape canvas task, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 844, height: 390 } });

  test('drawguess answering, canvas beside the side column', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'drawguess', roomReference('drawguess', 'ref-drawing'));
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
    await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawGuessDrawingCanvas));
    await expect(page.getByTestId(TESTIDS.roomTaskFrameFooter)).toBeInViewport({ ratio: 1 });
  });
});

/**
 * The column arrangement lets the canvas grow with the stage, the latest guesses peeking under
 * it; no guess log beside the canvas.
 */
test.describe('Visual — DrawGuess answering, portrait tablet', { tag: '@viewports' }, () => {
  const size = '768x1024';
  test.use({ viewport: { width: 768, height: 1024 } });
  for (const state of ['empty', 'eight-long-guesses', 'max-name-long-guess'] as const) {
    test(`drawguess answering, ${state}, ${size}`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'drawguess', roomReference('drawguess', `ref-${state}`));
      await expect(page.getByTestId(TESTIDS.drawGuessTaskFrame)).toHaveAttribute(
        'data-arrangement',
        'column',
      );
      await expect(page.getByTestId(TESTIDS.drawGuessGuessPeek)).toBeVisible();
      await expect(page.getByTestId(TESTIDS.roomTaskFrameAside)).toHaveCount(0);
      await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawGuessDrawingCanvas));
      await page.mouse.move(0, 0);
      await expectPage(page, `drawguess-answering-${state}-column-${size}`, {
        avatars: true,
        extent: 'viewport',
      });
    });
  }
});

// WebKit can report an intersection 1/64 CSS px narrower than an unclipped button.
function measureCategory(node: Element) {
  const problems: string[] = [];
  const { left, right, top, bottom, width, height } = node.getBoundingClientRect();
  const viewport = document.documentElement;
  if (left < 0 || right > viewport.clientWidth || top < 0 || bottom > viewport.clientHeight)
    problems.push('outside viewport');
  for (
    let parent = node.parentElement;
    parent && parent !== viewport;
    parent = parent.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(parent);
    if (overflowX === 'visible' && overflowY === 'visible') continue;
    const rect = parent.getBoundingClientRect();
    const startX = rect.left + parent.clientLeft;
    const startY = rect.top + parent.clientTop;
    const endX = startX + parent.clientWidth;
    const endY = startY + parent.clientHeight;
    const owner = parent.className || parent.tagName;
    if (overflowX !== 'visible' && (left < startX || right > endX))
      problems.push(`${owner}: clipped horizontally by [${startX}, ${endX}]`);
    if (overflowY !== 'visible' && (top < startY || bottom > endY))
      problems.push(`${owner}: clipped vertically by [${startY}, ${endY}]`);
  }
  const x = left + width / 2;
  const y = top + height / 2;
  const inset = 1 / devicePixelRatio;
  for (const [point, a, b] of [
    ['left', left + inset, y],
    ['right', right - inset, y],
    ['top', x, top + inset],
    ['bottom', x, bottom - inset],
    ['center', x, y],
  ] as const) {
    if (!node.contains(document.elementFromPoint(a, b))) problems.push(`blocked at ${point}`);
  }
  return { left, right, top, bottom, problems };
}

async function expectReachableCategories(page: Page) {
  const tabs = Object.values(TemplateCategory).map((category) =>
    page.getByTestId(TESTIDS.boardPickerCategoryTab(category)),
  );
  for (const tab of tabs) await expect(tab).toBeVisible();
  await settleFiniteAnimations(page);
  // Trial taps may scroll the sheet. Check every initial position before the first tap.
  for (const tab of tabs) {
    const bounds = await stableGeometry(page, () => tab.evaluate(measureCategory));
    expect(bounds.problems, `${tab}: ${JSON.stringify(bounds)}`).toEqual([]);
    expect(await tab.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  }
  for (const tab of tabs) await tab.tap({ trial: true });
}

test.describe('Visual — board picker at 360px, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('board picker categories', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    await new BoardPickerPage(page).waitForReady();
    await expectReachableCategories(page);
  });

  test('room settings with the board picker pushed', async ({ app }) => {
    test.setTimeout(120_000);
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
    await expectReachableCategories(page);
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

/** Check both sides of sonner's 600px break; only the phone needs a pixel reference. */
const TOAST_VIEWPORTS = [
  { width: 768, height: 1024 },
  { width: 375, height: 667 },
] as const;

/**
 * The gifts touch the drawing. The guess peek gets its own row below them.
 */
async function expectReactionChipsAboveGuessPeek(page: Page): Promise<void> {
  const peek = await page.getByTestId(TESTIDS.drawGuessGuessPeek).boundingBox();
  const chips = await page.getByTestId(TESTIDS.drawingReactionChips).boundingBox();
  if (peek === null || chips === null) {
    throw new Error('[FAIL-FAST] the guess peek or the reaction chips are not laid out');
  }
  const frameBottom = await page.getByTestId(TESTIDS.drawGuessDrawingCanvas).evaluate((input) => {
    const frame = input.closest('.drawing-canvas');
    if (!frame) throw new Error('[FAIL-FAST] missing drawing canvas frame');
    return frame.getBoundingClientRect().bottom;
  });
  expect(Math.abs(chips.y - frameBottom)).toBeLessThanOrEqual(1);
  expect(peek.y).toBeGreaterThanOrEqual(chips.y + chips.height);
}

test.describe(
  'Visual — DrawGuess answering at 360px, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 360, height: 800 } });

    for (const [state, recipe] of [
      ['empty', 'ref-drawing'],
      ['long guesses', 'ref-long'],
    ] as const) {
      test(`drawguess answering, ${state}`, async ({ app }) => {
        const { page } = app;
        await enterFixtureRoom(page, 'drawguess', roomReference('drawguess', recipe));
        await expectReactionChipsAboveGuessPeek(page);
        await expect(page.getByTestId(TESTIDS.drawingReactionChips)).toBeInViewport({ ratio: 1 });
        await expectDrawingAtFourThree(page.getByTestId(TESTIDS.drawGuessDrawingCanvas));
      });
    }
  },
);

test.describe('Visual — daily reward toast, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  for (const viewport of TOAST_VIEWPORTS) {
    const size = `${viewport.width}x${viewport.height}`;
    test.describe(size, () => {
      test.use({ viewport });

      test('daily reward toast', async ({ app }) => {
        const { page } = app;
        // Only a bound account claims the daily pack (useAutoClaimDailyReward.ts): binding the
        // guest makes the claim, and the reward arrives once the sign-up dialog has closed.
        await bindVisualAccount(page, 'visual-toast');
        const toast = page.getByTestId(TESTIDS.toast).filter({ hasText: '每日登录奖励' });
        await expect(toast).toBeVisible();
        // sonner holds its timer while the pointer is on the toast.
        await toast.hover();
        await expectToastTitleOnOneLine(toast);
        await expect(toast).toBeInViewport({ ratio: 1 });
        if (viewport.width !== 375) return;
        // The toast's rounded corners show the page behind it, where the account's email (random
        // each run) sits; it is hidden so only the toast is compared.
        await page.addStyleTag({
          content: `[data-testid="${TESTIDS.settingsEmail}"] { visibility: hidden; }`,
        });
        await expect(toast).toHaveScreenshot(`webkit-iphone-daily-reward-toast-${size}.png`, {
          animations: 'disabled',
        });
      });
    });
  }
});
