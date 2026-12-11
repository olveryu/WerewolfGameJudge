import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { setupNPlayerGame } from '../helpers/multi-player';
import { dismissDialogByOutsideClick } from '../helpers/ui';
import { RoomPage } from '../pages/RoomPage';

/**
 * Seating E2E Tests
 *
 * Regression tests for seat management:
 * 1. Single player manual seat + green seat badge
 * 2. Two player seating (non-host occupied seat noop)
 * 3. Host kicks seated player
 * 4. Host sees joiner seat update (broadcast)
 * 5. Seat switching clears old seat
 * 6. Stand up broadcasts empty seat
 *
 * Rooms come from the shared setup (`setupNPlayerGame` without starting): the host creates the
 * default werewolf room and takes seat 0, each joiner joins and takes the next seat. Tests that
 * need a joiner who has joined but not sat yet set up the host alone and join a second context.
 */

test.describe.configure({ mode: 'serial' });

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Werewolf — Seating', () => {
  test('single player manual seat shows green seat badge', async ({ browser }, testInfo) => {
    // The setup's host takes seat 0 (display 1) through 入座 and its receipt.
    const { fixture, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 1,
      startGame: false,
    });

    try {
      const room = new RoomPage(hostPage);
      await room.expectSeatOccupied(0);

      // "我" badge should be visible
      await room.expectMyBadgeVisible();

      await room.standUp(0);
      await room.expectSeatEmpty(0);
      await room.seatAt(0);

      await room.screenshot(testInfo, 'single-player-seated.png');
    } finally {
      await closeAll(fixture);
    }
  });

  test('two player seat conflict detection', async ({ browser }, testInfo) => {
    const host = await setupNPlayerGame(browser, { playerCount: 1, startGame: false });
    const joiner = await createPlayerContexts(browser, 1);
    const [pageB] = joiner.pages;

    try {
      const roomA = new RoomPage(host.hostPage);

      // Joiner joins
      const roomB = new RoomPage(pageB);
      await roomB.joinViaCode(host.roomCode);

      // Joiner taps host's occupied seat (index 0) - shows player profile card
      await roomB.getSeatTile(0).click();
      await expect(pageB.getByTestId(TESTIDS.playerProfileCard)).toBeVisible();
      // The profile card is the tap's outcome; no seat dialog stands beside it.
      await expect(pageB.getByTestId(TESTIDS.seatConfirmModal)).toHaveCount(0);

      // Dismiss profile card by clicking the overlay backdrop (outside the card)
      await dismissDialogByOutsideClick(pageB, pageB.getByTestId(TESTIDS.playerProfileCard));

      // Joiner takes seat 2 instead (seatAt asserts the own-seat badge on its receipt)
      await roomB.seatAt(1);

      // Host should see seat 2 occupied
      await roomA.expectSeatOccupied(1);

      await roomA.screenshot(testInfo, 'two-player-conflict.png');
    } finally {
      await closeAll(joiner);
      await closeAll(host.fixture);
    }
  });

  test('host kicks seated player', async ({ browser }, testInfo) => {
    const { fixture, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      startGame: false,
    });
    const pageB = joinerPages[0]!;

    try {
      const roomA = new RoomPage(hostPage);

      // Host sees seat 2 occupied
      await roomA.expectSeatOccupied(1);

      // Host kicks from the profile card; the seat empties on the kick's receipt
      const kick = await roomA.kickPlayer(1);

      // Joiner sees their seat badge disappear (kicked): the host's command, broadcast to B.
      await expect(
        pageB.getByTestId(TESTIDS.mySeatBadge),
        kick.uiMessage("the kicked joiner's own-seat badge gone"),
      ).not.toBeVisible({ timeout: BROADCAST_SETTLE_MS });

      await roomA.screenshot(testInfo, 'host-kick.png');
    } finally {
      await closeAll(fixture);
    }
  });

  test('host sees joiner seat update via broadcast', async ({ browser }, testInfo) => {
    const host = await setupNPlayerGame(browser, { playerCount: 1, startGame: false });
    const joiner = await createPlayerContexts(browser, 1);
    const [pageB] = joiner.pages;

    try {
      const roomA = new RoomPage(host.hostPage);

      // Host sees seat 2 empty before joiner
      await roomA.expectSeatEmpty(1);

      // Joiner joins
      const roomB = new RoomPage(pageB);
      await roomB.joinViaCode(host.roomCode);

      // Joiner takes seat 2
      await roomB.seatAt(1);
      await roomB.expectSeatOccupied(1);

      // Host receives the seat 2 update
      await roomA.expectSeatOccupied(1);

      await roomA.screenshot(testInfo, 'host-sees-joiner.png');
    } finally {
      await closeAll(joiner);
      await closeAll(host.fixture);
    }
  });

  test('seat switching clears old seat', async ({ browser }, testInfo) => {
    const { fixture, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      startGame: false,
    });
    const pageB = joinerPages[0]!;

    try {
      const roomA = new RoomPage(hostPage);
      const roomB = new RoomPage(pageB);
      await roomB.expectSeatOccupied(1);

      // Switch to seat 5: 换座 commits room.seat.take on B
      await roomB.moveToSeat(4);

      // The switch propagates: seat 5 taken, old seat 2 cleared, on both clients
      await roomB.expectSeatOccupied(4);
      await roomB.expectSeatEmpty(1);
      await roomA.expectSeatOccupied(4);
      await roomA.expectSeatEmpty(1);

      await roomA.screenshot(testInfo, 'seat-switch.png');
    } finally {
      await closeAll(fixture);
    }
  });

  test('stand up broadcasts empty seat to all', async ({ browser }, testInfo) => {
    const { fixture, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      startGame: false,
    });
    const pageB = joinerPages[0]!;

    try {
      const roomA = new RoomPage(hostPage);
      const roomB = new RoomPage(pageB);

      // Wait for host to see seat 2 occupied
      await roomA.expectSeatOccupied(1);

      // Joiner stands up; both clients see seat 2 empty
      await roomB.standUp(1);
      await roomB.expectSeatEmpty(1);
      await roomA.expectSeatEmpty(1);

      await roomA.screenshot(testInfo, 'stand-up.png');
    } finally {
      await closeAll(fixture);
    }
  });
});
