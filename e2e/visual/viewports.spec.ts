import { type Page } from '@playwright/test';

import { UNDERCOVER_TEST_WORD_PAIR } from '../../packages/web/src/test-utils/undercoverState';
import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect } from '../fixtures/app.fixture';
import { probeTargets } from '../helpers/reachability';
import { anySeatTestId, gotoWithRetry } from '../helpers/ui';
import { RoomPage } from '../pages/RoomPage';
import {
  expectDrawingAtFourThree,
  expectPage,
  expectWholeTermsUnbroken,
  seatTileBoxes,
  settleFiniteAnimations,
  stableGeometry,
  test,
} from './capture';
import {
  avalonNominationFixture,
  avalonVoteFixture,
  drawbluffScreenFixture,
  drawGuessAnsweringFixture,
  fibkingViewingFixture,
  pictionaryScreenFixture,
  undercoverViewingFixture,
  werewolfAvengerViewingFixture,
  werewolfSeerChoosingFixture,
  werewolfSheriffVoteFixture,
} from './room-fixtures';
import { enterWerewolfFixtureRoom, enterWerewolfNightFixtureRoom } from './roomFlows';
import { enterFixtureRoom } from './roomScene';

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

// Keep one existing reference for surfaces without an equivalent 390px capture.
const UNIQUE_SCREENS: readonly ViewportScreen[] = [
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
];

// Keep representative screenshots. Exercise intermediate sizes on the same mounted room.
const ROOM_ARRANGEMENT_MATRIX = [
  {
    width: 844,
    height: 390,
    names: ['werewolf-viewing-12', 'avalon-nomination', 'drawguess-answering'],
  },
  { width: 1024, height: 768, names: ['werewolf-night-seer-choosing', 'drawguess-answering'] },
];

test.describe('Visual — resize a live room', { tag: '@viewports' }, () => {
  test('portrait seat avatars stay stable through identity, night, voting and height changes', async ({
    browser,
  }) => {
    const phases = ROOM_ARRANGEMENT_SCREENS.filter((screen) => screen.name.startsWith('werewolf-'));
    expect(phases.map((screen) => screen.name)).toEqual(
      expect.arrayContaining([
        'werewolf-viewing-12',
        'werewolf-night-seer-choosing',
        'werewolf-sheriff-vote-seats',
      ]),
    );
    const fixture = await createPlayerContexts(browser, phases.length);
    try {
      const reference = new Map<number, number[]>();
      for (const [index, phase] of phases.entries()) {
        const page = fixture.pages[index]!;
        await page.setViewportSize({ width: 390, height: 932 });
        await phase.open(page);
        for (const height of [932, 844]) {
          await page.setViewportSize({ width: 390, height });
          await settleFiniteAnimations(page);
          const tiles = page
            .getByTestId(TESTIDS.roomSeatGrid)
            .getByTestId(anySeatTestId(TESTIDS.seatTile));
          await expect(tiles).toHaveCount(12);
          const sizes = await stableGeometry(page, () =>
            tiles.evaluateAll((nodes) =>
              nodes.map((tile) => {
                const avatar = tile.querySelector('.avatar');
                if (!avatar) throw new Error('Missing seat avatar');
                const { width, height, top } = avatar.getBoundingClientRect();
                return { width, height, top };
              }),
            ),
          );
          const columns = sizes.filter((size) => Math.abs(size.top - sizes[0]!.top) < 1).length;
          const widths = sizes.map((size) => size.width);
          const expected = reference.get(columns);
          if (!expected) reference.set(columns, widths);
          for (const [seat, avatar] of sizes.entries()) {
            expect(avatar.width).toBeGreaterThan(0);
            expect(avatar.height).toBeCloseTo(avatar.width, 0);
            if (expected)
              expect(avatar.width, `${phase.name} seat ${seat + 1} at ${height}`).toBeCloseTo(
                expected[seat]!,
                0,
              );
          }
        }
      }
      expect(reference.size, 'samples must exercise the same column count').toBe(1);
    } finally {
      await closeAll(fixture);
    }
  });

  for (const screen of ROOM_ARRANGEMENT_SCREENS) {
    test(`${screen.name} keeps content and controls in bounds`, async ({ app }) => {
      const { page } = app;
      await screen.open(page);
      const representative = [
        'werewolf-viewing-12',
        'avalon-nomination',
        'drawguess-answering',
      ].includes(screen.name);
      const sizes = representative
        ? ([
            [360, 800],
            [430, 932],
            [768, 1024],
            [1024, 768],
            [844, 390],
            [390, 844],
          ] as const)
        : ([
            [844, 390],
            [390, 844],
          ] as const);
      for (const [width, height] of sizes) {
        await test.step(`${width}x${height}`, async () => {
          await page.setViewportSize({ width, height });
          const frame = page.getByTestId(screen.drawing?.frame ?? TESTIDS.roomContent);
          await settleFiniteAnimations(page);
          await expect(frame).toBeVisible();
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
              expect(box.width).toBeGreaterThanOrEqual(44);
              expect(box.height).toBeGreaterThanOrEqual(44);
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
            const buttons = page
              .getByTestId(TESTIDS.roomSeatGrid)
              .getByTestId(anySeatTestId(TESTIDS.seatTilePressable));
            await expect(buttons).toHaveCount(boxes.length);
            expect(await buttons.evaluateAll(probeTargets, false)).toEqual([]);
            await expect(page.getByTestId(TESTIDS.roomActionZone)).toBeInViewport();
          }
        });
      }
    });
  }
});

for (const { names, ...viewport } of ROOM_ARRANGEMENT_MATRIX) {
  const size = `${viewport.width}x${viewport.height}`;
  test.describe(`Visual — room arrangement ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    for (const name of names) {
      const screen = ROOM_ARRANGEMENT_SCREENS.find((entry) => entry.name === name);
      if (!screen) throw new Error(`Missing representative room: ${name}`);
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

test.describe('Visual — distinct secondary screens', { tag: '@viewports' }, () => {
  test.use({ viewport: { width: 700, height: 900 } });
  for (const screen of UNIQUE_SCREENS) {
    test(screen.name, async ({ app }) => {
      await screen.open(app.page);
      await app.page.mouse.move(0, 0);
      await expectPage(app.page, `${screen.name}__700x900`, {
        avatars: screen.avatars,
        extent: 'viewport',
      });
    });
  }
});
