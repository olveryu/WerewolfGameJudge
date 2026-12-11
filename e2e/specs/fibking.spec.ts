import {
  FIB_DEFINITION_FIELD_MAX_LENGTH,
  FIB_DEFINITION_FIELD_MIN_LENGTH,
  FIB_WORD_MAX_LENGTH,
  FIB_WORD_MIN_LENGTH,
} from '@game-judge/game-engine/games/fibking/public';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  closeAll,
  type ColdRoomFixture,
  createColdRoomContext,
  createPlayerContexts,
  expect,
  test,
} from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { closeReviewDialog } from '../helpers/image-sharing';
import { FibConfigPage } from '../pages/FibConfigPage';
import { type FibIdentity, FibRoomPage, type FibWordDetails } from '../pages/FibRoomPage';
import { HomePage } from '../pages/HomePage';

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

const PURE_HAN_WORD_PATTERN = /^\p{Script=Han}+$/u;
const LATIN_LETTER_PATTERN = /[A-Za-z]/;

function expectWordDetails(details: FibWordDetails, shouldShowDefinition: boolean): void {
  expect(details.word.length).toBeGreaterThanOrEqual(FIB_WORD_MIN_LENGTH);
  expect(details.word.length).toBeLessThanOrEqual(FIB_WORD_MAX_LENGTH);
  expect(details.word).toMatch(PURE_HAN_WORD_PATTERN);
  if (shouldShowDefinition) {
    expect(details.definition).not.toBeNull();
    if (details.definition === null) {
      throw new Error('The Fib word details did not include the definition');
    }
    for (const field of [details.definition.coreMeaning, details.definition.usageNote]) {
      expect(field.length).toBeGreaterThanOrEqual(FIB_DEFINITION_FIELD_MIN_LENGTH);
      expect(field.length).toBeLessThanOrEqual(FIB_DEFINITION_FIELD_MAX_LENGTH);
      expect(field).not.toMatch(LATIN_LETTER_PATTERN);
    }
    return;
  }
  expect(details.definition).toBeNull();
}

function expectIdentityVisibility(identity: FibIdentity): void {
  expectWordDetails(identity, identity.role === '老实人');
}

/**
 * Another page views its identity: its 查看身份 reaches it as the broadcast of the host's deal (and
 * the server's word preparation the host already waited for), so it is synced first.
 */
async function viewBroadcastIdentity(room: FibRoomPage): Promise<FibIdentity> {
  await room.roomAction(TESTIDS.roomViewIdentityButton, BROADCAST_SETTLE_MS);
  return room.viewIdentity();
}

/** The host's 开始游戏 follows another page's last role.viewed receipt: synced before begin. */
async function beginAfterOthersViewed(hostRoom: FibRoomPage): Promise<void> {
  await hostRoom.expectRoomAction(TESTIDS.startGameButton, '开始游戏', BROADCAST_SETTLE_MS);
  await hostRoom.beginGame();
}

test.describe('FibKing', () => {
  test('supports 20 players and blocks incrementing past the product maximum', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, 1);
    const [page] = fixture.pages;

    try {
      await new HomePage(page).clickCreateRoom('fibking');
      const config = new FibConfigPage(page);
      await config.waitForCreateMode();
      await config.setPlayerCount(20);
      await config.expectIncrementDisabledAtMaximum();
      await config.expectPlayerCount(20);
      await config.createRoom();

      const room = new FibRoomPage(page);
      await room.waitForReady('created');
      await room.expectNoWerewolfOverlay();
      await room.expectPlayerCountHeading(20);
      await room.expectSeatCount(20);
    } finally {
      await closeAll(fixture);
    }
  });

  test('shared room shell drives real players, identities, reveal, and restart', async ({
    browser,
  }, testInfo) => {
    const fixture = await createPlayerContexts(browser, 3);
    const [hostPage, ...joinerPages] = fixture.pages;
    let coldRoom: ColdRoomFixture | null = null;

    try {
      await new HomePage(hostPage).clickCreateRoom('fibking');
      const config = new FibConfigPage(hostPage);
      await config.waitForCreateMode();
      await config.createRoom();

      const hostRoom = new FibRoomPage(hostPage);
      await hostRoom.waitForReady('created');
      await hostRoom.expectNoWerewolfOverlay();
      const roomCode = await hostRoom.getRoomCode();
      await hostRoom.seatAt(0);

      // 2 preauthenticated joiners + 1 cold deep-link joiner; cold sits at 7
      // so the shrink-rejection below has an occupied seat beyond the target.
      const firstBatchRooms = joinerPages.map((page) => new FibRoomPage(page));
      for (const room of firstBatchRooms) await room.joinViaCode(roomCode);
      coldRoom = await createColdRoomContext(browser, roomCode);
      const coldRoomPage = new FibRoomPage(coldRoom.page);
      await firstBatchRooms[0]!.seatAt(1);
      await firstBatchRooms[1]!.seatAt(2);
      await coldRoomPage.seatAt(7);

      await hostRoom.openRules();
      await hostRoom.returnFromRules();

      await hostRoom.openShare();
      await hostRoom.expectShareRoomCode(roomCode);
      await hostRoom.closeShare();

      // Shrinking below occupied seats is rejected; grow back to 8 and save.
      await hostRoom.openConfig();
      const editConfig = new FibConfigPage(hostPage);
      await editConfig.setPlayerCount(4);
      await editConfig.saveExpectingRejectedShrink();
      for (let playerCount = 5; playerCount <= 8; playerCount += 1) {
        await editConfig.increment();
        await editConfig.expectPlayerCount(playerCount);
      }
      await editConfig.save();
      await hostRoom.waitForReady('other');
      await coldRoomPage.moveToSeat(3);

      await hostRoom.openUserSettings();
      await hostRoom.returnFromUserSettings();

      await firstBatchRooms[1]!.standUp(2);
      await firstBatchRooms[1]!.seatAt(2);

      await hostRoom.kickPlayer(1);
      // The host's kick receipt reaches the kicked page as a broadcast: its seat empties first.
      await firstBatchRooms[0]!.expectSeatEmpty(1);
      await firstBatchRooms[0]!.expectNotSeated();
      await firstBatchRooms[0]!.seatAt(1);

      // Everyone is within seats 0-3 now; shrink the room to 4 seats.
      await hostRoom.openConfig();
      await editConfig.setPlayerCount(4);
      const shrunk = await editConfig.save();
      await hostRoom.waitForReady('other');

      // Seat-readiness gate: all 4 real players seated, no bots involved.
      await expect(
        hostRoom.actionZone.getByTestId(TESTIDS.assignRolesButton),
        shrunk.uiMessage('分配角色 offered'),
      ).toBeVisible();
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');

      // Kicking one seated player must not remove the others.
      await hostRoom.kickPlayer(2);
      await hostRoom.expectSeatOccupied(3);
      await firstBatchRooms[1]!.expectSeatEmpty(2);
      await firstBatchRooms[1]!.expectNotSeated();
      await firstBatchRooms[1]!.seatAt(2);
      // The re-seat is another page's receipt.
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色', BROADCAST_SETTLE_MS);

      await hostRoom.screenshot(testInfo, 'fibking-lobby-four-player.png');
      await hostRoom.startRound();

      const identities: FibIdentity[] = [];
      const realRooms = [hostRoom, ...firstBatchRooms, coldRoomPage];
      for (const room of realRooms) {
        const identity =
          room === hostRoom ? await room.viewIdentity() : await viewBroadcastIdentity(room);
        identities.push(identity);
        expectIdentityVisibility(identity);
        await room.confirmIdentityView();
      }

      expect(new Set(identities.map((identity) => identity.word)).size).toBe(1);
      expect(identities.filter((identity) => identity.role === '大聪明')).toHaveLength(1);
      expect(identities.filter((identity) => identity.role === '老实人')).toHaveLength(1);
      expect(identities.filter((identity) => identity.role === '瞎掰王')).toHaveLength(2);

      const firstWord = identities[0]!.word;
      await beginAfterOthersViewed(hostRoom);
      await hostRoom.redrawRound();
      const redrawnIdentity = await hostRoom.viewIdentity();
      expectIdentityVisibility(redrawnIdentity);
      expect(redrawnIdentity.word).not.toBe(firstWord);
      await hostRoom.confirmIdentityView();

      await hostRoom.returnToLobby();
      for (let seat = 0; seat < 4; seat += 1) {
        await hostRoom.expectSeatOccupied(seat);
      }
      await hostRoom.expectLobbySeatOperations();

      await hostRoom.startRound();
      const restartedIdentity = await hostRoom.viewIdentity();
      expectIdentityVisibility(restartedIdentity);
      expect([firstWord, redrawnIdentity.word]).not.toContain(restartedIdentity.word);
      await hostRoom.confirmIdentityView();
      const roundTwoIdentities: FibIdentity[] = [restartedIdentity];
      for (const room of [...firstBatchRooms, coldRoomPage]) {
        const identity = await viewBroadcastIdentity(room);
        expectIdentityVisibility(identity);
        roundTwoIdentities.push(identity);
        await room.confirmIdentityView();
      }
      // Identity order matches seats: host 0, joiners 1 and 2, cold 3.
      const honestSeat = roundTwoIdentities.findIndex((identity) => identity.role === '老实人');
      const fibberSeat = roundTwoIdentities.findIndex((identity) => identity.role === '瞎掰王');
      if (honestSeat < 0 || fibberSeat < 0) {
        throw new Error('Round two identities did not include an honest and a fibber seat');
      }
      await beginAfterOthersViewed(hostRoom);

      await hostRoom.screenshot(testInfo, 'fibking-ongoing.png');
      // A wrong guess only reveals that seat's role; the round keeps running.
      await hostRoom.guessSeat(fibberSeat);
      await hostRoom.expectSeatRoleLabel(fibberSeat, '瞎掰王');
      await hostRoom.expectOngoing();
      // Guessing the honest seat ends the round like revealing the answer.
      await hostRoom.guessSeat(honestSeat);
      const result = await hostRoom.viewResult();
      expectWordDetails(result, true);
      await hostRoom.closePublicView();
      // A seated player reviews the ended round （本局复盘）: the word as the
      // headline, with 大聪明 having found 老实人.
      // The guess ended the round on the host; the joiner sees it as a broadcast.
      const reviewPage = joinerPages[0]!;
      const reviewRoom = new FibRoomPage(reviewPage);
      await (
        await reviewRoom.roomAction(TESTIDS.roomReviewOpenButton, BROADCAST_SETTLE_MS)
      ).click();
      const reviewDialog = reviewPage.getByTestId(TESTIDS.roomReviewDialog);
      await expect(reviewDialog).toContainText(result.word);
      await expect(reviewDialog).toContainText('大聪明选中了老实人');
      await closeReviewDialog(reviewPage);
      await expect(reviewDialog).toHaveCount(0);

      await hostRoom.returnToLobby();
      await hostRoom.startRound();
      // The review belongs to the ended round. The joiner's 查看身份 of the new deal is the positive
      // sync point (it follows the restart) before the absence check.
      await reviewRoom.roomAction(TESTIDS.roomViewIdentityButton, BROADCAST_SETTLE_MS);
      await reviewRoom.closeMenu();
      await reviewRoom.expectRoomActionAbsent(TESTIDS.roomReviewOpenButton);
      for (const room of realRooms) {
        if (room === hostRoom) await room.viewIdentity();
        else await viewBroadcastIdentity(room);
        await room.confirmIdentityView();
      }
      await beginAfterOthersViewed(hostRoom);
      for (let seat = 0; seat < 4; seat += 1) {
        await hostRoom.expectSeatOccupied(seat);
      }
      await hostRoom.expectOngoing();

      await hostRoom.revealRound();
      await hostRoom.returnToLobby();
      for (let seat = 0; seat < 4; seat += 1) {
        await hostRoom.expectSeatOccupied(seat);
      }
      await hostRoom.expectLobbySeatOperations();
    } finally {
      await coldRoom?.context.close();
      await closeAll(fixture);
    }
  });
});
