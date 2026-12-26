import { type Locator, type Page } from '@playwright/test';

import { TemplateCategory } from '../../packages/game-engine/src/games/werewolf/public';
import { USER_SETTINGS_KEY } from '../../packages/web/src/config/storageKeys';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { startRoomCreation } from '../helpers/home';
import { anySeatTestId } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { RoomPage } from '../pages/RoomPage';
import {
  expectDrawingAtFourThree,
  expectPage,
  movePointerOffSheet,
  seatTileBoxes,
  settleFiniteAnimations,
  test,
} from './capture';
import { bindVisualAccount } from './pageFlows';
import {
  avalonNominationFixture,
  avalonQuestFixture,
  avalonVoteFixture,
  DRAWGUESS_EIGHT_LONG_WRONG_GUESSES,
  DRAWGUESS_LONG_WRONG_GUESSES,
  DRAWGUESS_MAX_NAME,
  drawGuessAnsweringFixture,
  secrethitlerVotingFixture,
  werewolfAvengerViewingFixture,
  werewolfSeerChoosingFixture,
  werewolfSheriffVoteFixture,
} from './room-fixtures';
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

/** A resize can start overflowing before the room has fitted the last whole unit. */
async function expectShortZone(zone: Locator, kind: ScrollEdgeKind) {
  await zone.page().setViewportSize({ width: 844, height: 320 });
  await expect(zone).toHaveCSS('--whole-unit-fit', /^\d+(\.\d+)?px$/);
  await expectEndsUnderWholeUnit(zone, kind);
}

/** Both actions fit again at the capture height. */
async function expectZoneFitsAfterResize(zone: Locator, lastKey: Locator) {
  await zone.page().setViewportSize({ width: 844, height: 390 });
  await expect
    .poll(() => zone.evaluate((element) => element.scrollHeight - element.clientHeight))
    .toBe(0);
  await expect(lastKey).toBeInViewport({ ratio: 1 });
}

test.describe(
  'Visual — pinned keys in a short window, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 844, height: 390 } });

    test('avalon vote dialog', async ({ app }) => {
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

    test('werewolf sheriff vote seats, lookup bar', async ({ app }) => {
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
      await expectZoneFitsAfterResize(zone, skip);
      await expectClearOfScrollEdge(zone, 'pinned-row', skip, 'the skip key');
      await page.mouse.move(0, 0);
      await expectPage(page, 'webkit-iphone-werewolf-seer-choosing__844x390', {
        avatars: true,
        extent: 'viewport',
        scrollDriven: true,
      });
    });

    test('avalon quest dialog', async ({ app }) => {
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
        await expectPage(page, `webkit-iphone-${game}-vote-closed__844x390`, {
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
      await enterWerewolfFixtureRoom(page, werewolfAvengerViewingFixture('first'));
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
      await expectZoneFitsAfterResize(zone, start);
      await expect(start).toBeDisabled();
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

test.describe(
  'Visual — docked zone in a short window, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 320, height: 568 } });

    test('werewolf sheriff vote, host section past the zone', async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, werewolfSheriffVoteFixture());
      const zone = new RoomPage(page).actionZone;
      await expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeVisible();
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await expect.poll(() => zone.evaluate((element) => element.scrollTop)).toBe(0);
      await settleFiniteAnimations(page);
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
      await openSeerChoosing(page);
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
  test.describe(
    `Visual — split seat room ${size}, WebKit iPhone`,
    { tag: '@webkit-iphone' },
    () => {
      test.use({ viewport });

      test(`${name}, seats beside the side column`, async ({ app }) => {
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
test.describe('Visual — column seat room 669x868, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 669, height: 868 } });

  test('werewolf-viewing-12, zone under the seats', async ({ app }) => {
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
});

/**
 * A canvas task in a landscape window (RoomTaskFrame.css): the canvas stands on the left at the
 * frame's height, the guess log and the composer in the side column beside it.
 */
test.describe(
  'Visual — split canvas task 806x540, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 806, height: 540 } });

    test('drawguess answering, canvas beside the side column', async ({ app }) => {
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
  test.describe(`Visual — DrawGuess answering, column ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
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
      test(`drawguess answering, ${state}, ${size}`, async ({ app }) => {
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

test.describe('Visual — board picker at 320px, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('board picker categories', async ({ app }) => {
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

test.describe(
  'Visual — DrawGuess answering at 320px, WebKit iPhone',
  { tag: '@webkit-iphone' },
  () => {
    test.use({ viewport: { width: 320, height: 568 } });

    for (const [state, wrongGuesses] of [
      ['empty', []],
      ['long guesses', DRAWGUESS_LONG_WRONG_GUESSES],
    ] as const) {
      test(`drawguess answering, ${state}`, async ({ app }) => {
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
