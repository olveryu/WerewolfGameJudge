import { expect, type Page, test } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts } from '../fixtures/app.fixture';
import { gateCommandFrames, type HeldCommand } from '../helpers/command-frames';
import {
  closeReviewDialog,
  downloadReviewImage,
  REVIEW_CAPTURE_TIMEOUT_MS,
} from '../helpers/image-sharing';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

test.setTimeout(300_000);

const ELIMINATION_HINT = '点座位选择出局的玩家';
const VIEWING_PROGRESS_PATTERN = /^\d+\/6 位玩家已查看词卡，等待剩余玩家$/;

/** Acknowledge the open word card, once its entrance has unlocked 知道了. */
async function hideWordCard(page: Page): Promise<void> {
  const hideButton = page.getByTestId(TESTIDS.roleCardConfirmButton);
  await expect(hideButton).toHaveText('知道了');
  await expect(hideButton).not.toHaveAttribute('aria-disabled', 'true');
  await hideButton.click();
  await expect(page.getByTestId(TESTIDS.undercoverWord)).toHaveCount(0);
}

async function openWordCard(page: Page): Promise<void> {
  await (await new RoomPage(page).viewIdentityButton()).click();
  await pressPromptButton(page, { title: '查看词卡？', buttonIndex: 1, buttonLabel: '查看' });
}

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 375, height: 812 },
]) {
  test(`Undercover offline reveal and blank victory at ${viewport.width}px`, async ({
    browser,
  }, testInfo) => {
    const fixture = await createPlayerContexts(browser, 6);
    const [hostPage, ...joinerPages] = fixture.pages;
    for (const page of fixture.pages) await page.setViewportSize(viewport);
    const hostRoom = new RoomPage(hostPage);
    const joinerRooms = joinerPages.map((page) => new RoomPage(page));
    const allPages = [hostPage, ...joinerPages];
    // Hold the first reveal COMMAND frame at the socket so the test can
    // assert the buttons stay disabled while it is in flight. The gate
    // must be installed before the host enters the room: the socket is
    // created on room entry, and later routes miss it.
    const revealGate = await gateCommandFrames(hostPage);
    let heldRevealPromise: Promise<HeldCommand> | null = null;
    try {
      await new HomePage(hostPage).clickCreateRoom('undercover');
      // 分类来自线上词库 inventory：e2e 词库只有部分分类，schema 全集里的其余分类不可选。
      const foodCategory = hostPage.getByTestId(
        TESTIDS.gameConfigFieldOption('undercover', 'category', 'food'),
      );
      await expect(foodCategory).toBeVisible();
      await expect(foodCategory).toHaveAccessibleName('吃喝美食');
      await expect(
        hostPage.getByTestId(TESTIDS.gameConfigFieldOption('undercover', 'category', 'nature')),
      ).toHaveCount(0);
      const playerCount = hostPage.getByTestId(
        TESTIDS.gameConfigField('undercover', 'numberOfPlayers'),
      );
      await playerCount.fill('6');
      await expect(playerCount).toHaveValue('6');
      const blankSwitch = hostPage.getByTestId(TESTIDS.gameConfigField('undercover', 'hasBlank'));
      await expect(blankSwitch).toHaveAccessibleName('白板');
      await blankSwitch.click();
      await expect(
        hostPage.getByTestId(TESTIDS.gameConfigScreenRoot('undercover')),
      ).not.toContainText('测试模式');
      await hostPage.getByTestId(TESTIDS.gameConfigSubmit('undercover')).click();
      await hostRoom.waitForReady('host');
      await expect(hostPage.getByTestId(TESTIDS.roomMenuButton)).toBeInViewport();
      await hostPage.screenshot({
        path: testInfo.outputPath(`undercover-lobby-${viewport.width}.png`),
      });
      const roomUrl = hostPage.url();
      await hostRoom.clickRoomAction(TESTIDS.roomGuideButton('undercover'));
      await expect(hostPage.getByTestId(TESTIDS.gameGuideHeading)).toHaveText(
        '描述词语，找出不同的人',
      );
      await expect(hostPage).toHaveURL(roomUrl);
      expect(
        await hostPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await hostPage.screenshot({
        path: testInfo.outputPath(`undercover-guide-${viewport.width}.png`),
      });
      await hostPage.keyboard.press('Escape');
      await expect(hostPage.getByTestId(TESTIDS.gameGuideHeading)).toBeHidden();
      await hostPage.reload();
      await hostRoom.waitForReady('host');

      // Six real players take seats; no bots involved.
      const roomCode = await hostRoom.getRoomCode();
      await hostRoom.expectNotSeated();
      await hostRoom.seatAt(0);
      for (let i = 0; i < joinerRooms.length; i += 1) {
        await joinerRooms[i]!.joinViaCode(roomCode);
        await joinerRooms[i]!.seatAt(i + 1);
      }
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');

      // Clearing seats unseats everyone but keeps them in the room; all six re-seat.
      await hostRoom.clickRoomAction(TESTIDS.roomClearSeatsButton);
      // Destructive alert has [Cancel, 清空座位]; the confirm is alert-button-1.
      await hostPage.getByTestId(TESTIDS.alertButton(1)).click();
      await hostRoom.expectHostTaskBlockedReason(
        TESTIDS.assignRolesButton,
        '座位尚未坐满（还差 6 人）',
      );
      await hostRoom.seatAt(0);
      for (let i = 0; i < joinerRooms.length; i += 1) {
        await joinerRooms[i]!.seatAt(i + 1);
      }
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');
      // Seated players see the current lobby status above the seats.
      await expect(joinerPages[0]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
        '座位已满，等待房主分配角色',
      );

      await hostRoom.clickRoomAction(TESTIDS.assignRolesButton);
      await hostRoom.confirmRoomAction('分配角色？');
      await hostRoom.expectMenuClosed();
      await hostRoom.expectZoneAction(TESTIDS.roomViewIdentityButton, '查看词卡');
      await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveCount(0);
      // Every real player views their own word card on their own page.
      const cards: string[] = [];
      for (const page of joinerPages) {
        await openWordCard(page);
        cards.push(await page.getByTestId(TESTIDS.undercoverWord).innerText());
        await hideWordCard(page);
      }
      await hostRoom.expectHostTaskBlockedReason(TESTIDS.startGameButton, VIEWING_PROGRESS_PATTERN);
      await openWordCard(hostPage);
      cards.unshift(await hostPage.getByTestId(TESTIDS.undercoverWord).innerText());
      await hideWordCard(hostPage);
      expect(cards.filter((word) => word === '你是白板')).toHaveLength(1);
      await hostRoom.expectRoomAction(TESTIDS.startGameButton, '开始游戏');
      await hostRoom.clickRoomAction(TESTIDS.startGameButton);
      await hostRoom.confirmRoomAction('开始游戏？');
      // PR-B G-1: the speaking order is resident in the bottom panel
      // for everyone once the round is ongoing (server round state).
      const speakingOrder = hostPage.getByTestId(TESTIDS.actionMessage);
      await expect(speakingOrder).toHaveText(/^本轮从 \d+ 号起按座位顺序发言$/);
      const speakingOrderText = await speakingOrder.innerText();
      await expect(joinerPages[0]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
        speakingOrderText,
      );
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      await hostRoom.clickRoomAction(TESTIDS.roomViewIdentityButton);
      await pressPromptButton(hostPage, {
        title: '查看词卡？',
        buttonIndex: 1,
        buttonLabel: '查看',
      });
      await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveText(cards[0]!);
      await hostPage.reload();
      await hostRoom.waitForReady('host');
      // Reload consistency: the same speaking order sentence is still
      // there, derived from the same server round after a fresh load.
      await expect(hostPage.getByTestId(TESTIDS.actionMessage)).toHaveText(speakingOrderText);
      await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveCount(0);
      await hostPage.screenshot({
        path: testInfo.outputPath(`undercover-speaking-${viewport.width}.png`),
      });
      const civilians = cards
        .map((word, seat) => ({ word, seat }))
        .filter(
          ({ word }) => word !== '你是白板' && cards.filter((other) => other === word).length > 1,
        );
      expect(civilians).toHaveLength(4);
      for (const [eliminatedIndex, { seat }] of civilians.entries()) {
        // The elimination is the host's task: the seats are live, and the question is asked and
        // answered in the action zone.
        await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
        const zone = hostRoom.actionZone;
        const confirmKey = zone.getByTestId(TESTIDS.roomActionZoneConfirm);
        const cancelKey = zone.getByTestId(TESTIDS.roomActionZoneCancel);
        if (seat !== civilians[0]!.seat) {
          await hostRoom.getSeatTile(civilians[0]!.seat).click();
          await expect(zone).toHaveAttribute('data-zone-state', 'choices');
        }
        await hostRoom.getSeatTile(seat).click();
        const question = await readPromptText(hostPage, 10_000, `让${seat + 1}号出局？`);
        expect(question).toContain('将被揭晓身份并立即出局。此操作不可撤销。');
        expect(question).not.toMatch(/平民|卧底|白板/);
        if (seat === civilians[0]!.seat) {
          await cancelKey.click();
          await expect(zone).toHaveAttribute('data-zone-state', 'choices');
          await expect(hostRoom.getSeatTile(seat)).not.toHaveAttribute('aria-pressed', 'true');
          await hostRoom.getSeatTile(seat).click();
          await expect(zone).toHaveAttribute('data-zone-state', 'confirm');
          // The question stays inside the viewport at every width, its keys fully on screen.
          await expect(cancelKey).toBeInViewport({ ratio: 1 });
          await expect(confirmKey).toBeInViewport({ ratio: 1 });
          await hostPage.screenshot({
            path: testInfo.outputPath(`undercover-confirm-${viewport.width}.png`),
            animations: 'disabled',
          });
          heldRevealPromise = revealGate.waitForHeld('undercover.round.reveal');
        }
        // The confirm key ignores presses for a moment after it appears.
        await expect(confirmKey).toHaveAttribute('data-armed', 'true');
        await confirmKey.click();
        if (heldRevealPromise !== null) {
          const heldReveal = await heldRevealPromise;
          heldRevealPromise = null;
          await expect(confirmKey).toBeDisabled();
          await expect(cancelKey).toBeDisabled();
          heldReveal.release();
        }
        await expect(zone).not.toHaveAttribute('data-zone-state', 'confirm');
        // Revealed civilians read 「已出局 · 平民」; civilians still in play carry no label.
        for (const [index, civilian] of civilians.entries()) {
          const label = hostPage.getByTestId(TESTIDS.seatSecondaryLabel(civilian.seat));
          if (index <= eliminatedIndex) await expect(label).toHaveText('已出局 · 平民');
          else await expect(label).toHaveCount(0);
        }
        if (seat === 0 && civilians[civilians.length - 1]?.seat !== 0) {
          await hostRoom.clickRoomAction(TESTIDS.roomViewIdentityButton);
          await pressPromptButton(hostPage, {
            title: '查看词卡？',
            buttonIndex: 1,
            buttonLabel: '查看',
          });
          await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveText(cards[0]!);
          await hideWordCard(hostPage);
        }
      }
      // The conclusion lives in the shared review （本局复盘）: a seated player
      // opens it from the shared actions surface and exports the one-page report image.
      const reviewPage = joinerPages[0]!;
      await new RoomPage(reviewPage).clickRoomAction(TESTIDS.roomReviewOpenButton);
      const reviewDialog = reviewPage.getByTestId(TESTIDS.roomReviewDialog);
      await expect(reviewDialog).toContainText('白板获胜');
      await hostRoom.expectRoomActionAbsent(TESTIDS.roomViewIdentityButton);
      const shareButton = reviewDialog.getByTestId(TESTIDS.roomReviewShareButton);
      // The control reads its share label once the background capture is ready.
      await expect(shareButton).toContainText('保存／分享图片', {
        timeout: REVIEW_CAPTURE_TIMEOUT_MS,
      });
      await downloadReviewImage(shareButton, `undercover-${roomCode}.png`);
      await closeReviewDialog(reviewPage);
      await expect(reviewDialog).toHaveCount(0);
      const endedZone = hostRoom.actionZone;
      await expect(endedZone.getByTestId(TESTIDS.roomReviewHostAction)).toBeVisible();
      await expect(endedZone.getByTestId(TESTIDS.restartButton)).toBeVisible();
      await hostPage.screenshot({
        path: testInfo.outputPath(`undercover-ended-${viewport.width}.png`),
      });
      expect(
        await hostPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await endedZone.getByTestId(TESTIDS.restartButton).click();
      await pressPromptButton(hostPage, {
        title: '重新开始？',
        buttonIndex: 1,
        buttonLabel: '重新开始',
      });
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');
      // The review belongs to the concluded round: it is gone after reset.
      await new RoomPage(reviewPage).expectRoomActionAbsent(TESTIDS.roomReviewOpenButton);
      for (const { seat } of civilians) {
        await expect(hostPage.getByTestId(TESTIDS.seatSecondaryLabel(seat))).toHaveCount(0);
      }
      await hostRoom.clickRoomAction(TESTIDS.assignRolesButton);
      await hostRoom.confirmRoomAction('分配角色？');
      await hostRoom.expectMenuClosed();
      for (const page of allPages) {
        await openWordCard(page);
        await hideWordCard(page);
      }
      await hostRoom.clickRoomAction(TESTIDS.startGameButton);
      await hostRoom.confirmRoomAction('开始游戏？');
      await hostRoom.expectMenuClosed();
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      await hostRoom.clickRoomAction(TESTIDS.restartButton);
      await pressPromptButton(hostPage, {
        title: '重新开始？',
        buttonIndex: 0,
        buttonLabel: '取消',
      });
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      await hostRoom.clickRoomAction(TESTIDS.restartButton);
      await pressPromptButton(hostPage, {
        title: '重新开始？',
        buttonIndex: 1,
        buttonLabel: '重新开始',
      });
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');
    } finally {
      await revealGate.stop();
      await closeAll(fixture);
    }
  });
}
