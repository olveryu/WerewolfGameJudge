import { type Page } from '@playwright/test';

import { UNDERCOVER_TEST_WORD_PAIR } from '../../packages/web/src/test-utils/undercoverState';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import {
  expectPinnedHomeHero,
  startRoomCreation,
  suppressVersionAnnouncement,
} from '../helpers/home';
import { gotoWithRetry } from '../helpers/ui';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { RoomPage } from '../pages/RoomPage';
import {
  expectDrawingAtFourThree,
  expectPage,
  expectWholeTermsUnbroken,
  movePointerOffSheet,
  seatTileBoxes,
  test,
} from './capture';
import {
  avalonNominationFixture,
  avalonVoteFixture,
  drawbluffScreenFixture,
  drawGuessAnsweringFixture,
  fibkingViewingFixture,
  pictionaryScreenFixture,
  secrethitlerVotingFixture,
  undercoverViewingFixture,
  werewolfAvengerViewingFixture,
  werewolfSeerChoosingFixture,
  werewolfSheriffVoteFixture,
} from './room-fixtures';
import {
  enterWerewolfFixtureRoom,
  enterWerewolfNightFixtureRoom,
  openIdentityReveal,
} from './roomFlows';
import { enterFixtureRoom } from './roomScene';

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

test.describe('Visual — resize a live room', { tag: '@viewports' }, () => {
  for (const screen of ROOM_ARRANGEMENT_SCREENS) {
    test(`${screen.name} keeps content and controls in bounds`, async ({ app }) => {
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
        await test.step(`${width}x${height}`, async () => {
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
  test.describe(`Visual — room arrangement ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    for (const screen of ROOM_ARRANGEMENT_SCREENS) {
      test(`${screen.name} at ${size}`, async ({ app }) => {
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
  test.describe(`Visual — window ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    for (const screen of VIEWPORT_SCREENS) {
      test(`${screen.name} at ${size}`, async ({ app }) => {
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
