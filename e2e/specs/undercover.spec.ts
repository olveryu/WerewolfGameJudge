import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  REVIEW_CAPTURE_TIMEOUT_MS,
  ROUTE_CHUNK_LOAD_MS,
  UI_SETTLE_MS,
} from '../helpers/budgets';
import { awaitCommit, type CommitReceipt, gateCommandFrames } from '../helpers/command-frames';
import { closeReviewDialog, downloadReviewImage } from '../helpers/image-sharing';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

test.setTimeout(300_000);

const ELIMINATION_HINT = '点座位选择出局的玩家';
const VIEWING_PROGRESS_PATTERN = /^\d+\/6 位玩家已查看词卡，等待剩余玩家$/;

/** The open word card's 知道了, once its entrance has unlocked it. */
async function readyWordCardConfirm(page: Page) {
  const hideButton = page.getByTestId(TESTIDS.roleCardConfirmButton);
  await expect(hideButton).toHaveText('知道了');
  await expect(hideButton).not.toHaveAttribute('aria-disabled', 'true');
  return hideButton;
}

/**
 * First view during the viewing phase: 知道了 submits `undercover.role.viewed` and the card
 * closes once it is confirmed (useUndercoverRoundControls.ts:171-186).
 */
async function confirmWordCard(page: Page): Promise<CommitReceipt> {
  const receipt = await awaitCommit(
    page,
    'undercover.role.viewed',
    await readyWordCardConfirm(page),
  );
  await expect(
    page.getByTestId(TESTIDS.undercoverWord),
    receipt.uiMessage('the word card closed'),
  ).toHaveCount(0);
  return receipt;
}

/** A re-view during the round: 知道了 is the local closeCard (useUndercoverRoundControls.ts:187). */
async function closeWordCard(page: Page): Promise<void> {
  await (await readyWordCardConfirm(page)).click();
  await expect(page.getByTestId(TESTIDS.undercoverWord)).toHaveCount(0);
}

/**
 * 查看词卡 → 「查看」 shows the card locally (no command). `budgetMs`: UI_SETTLE_MS once the page
 * has the viewing phase; BROADCAST_SETTLE_MS when it reaches the page as the host's assignment,
 * whose viewing phase follows the server effect's word fetch (api-worker undercover/effects.ts).
 */
async function openWordCard(page: Page, budgetMs: number): Promise<void> {
  await (await new RoomPage(page).roomAction(TESTIDS.roomViewIdentityButton, budgetMs)).click();
  await pressPromptButton(page, {
    title: '查看词卡？',
    buttonIndex: 1,
    buttonLabel: '查看',
    command: null,
  });
}

/**
 * 分配角色 submits `undercover.roles.assign` (useUndercoverRoundControls.ts:268); the viewing phase
 * arrives after the server effect fetches the words and commits `undercover.round.complete`, so the
 * host's 查看词卡 is a broadcast after the receipt.
 */
async function assignWords(hostRoom: RoomPage): Promise<void> {
  const receipt = await hostRoom.clickRoomActionAndConfirm(
    TESTIDS.assignRolesButton,
    '分配角色？',
    'undercover.roles.assign',
  );
  if (receipt === null) throw new Error('[FAIL-FAST] 分配角色 declared a command');
  await hostRoom.expectMenuClosed();
  await hostRoom.expectZoneAction(TESTIDS.roomViewIdentityButton, '查看词卡', BROADCAST_SETTLE_MS);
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
    // Hold the first reveal COMMAND frame at the socket so the test can
    // assert the buttons stay disabled while it is in flight. The gate
    // must be installed before the host enters the room: the socket is
    // created on room entry, and later routes miss it.
    const revealGate = await gateCommandFrames(hostPage);
    try {
      await new HomePage(hostPage).clickCreateRoom('undercover');
      await expect(hostPage.getByTestId(TESTIDS.gameConfigScreenRoot('undercover'))).toBeVisible({
        timeout: ROUTE_CHUNK_LOAD_MS,
      });
      // 词对全部混抽：房主配置里没有分类。
      await expect(
        hostPage.getByTestId(TESTIDS.gameConfigField('undercover', 'category')),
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
      await hostRoom.waitForReady('created');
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
      await hostRoom.waitForReady('other');

      // Six real players take seats; no bots involved.
      const roomCode = await hostRoom.getRoomCode();
      await hostRoom.expectNotSeated();
      await hostRoom.seatAt(0);
      for (let i = 0; i < joinerRooms.length; i += 1) {
        await joinerRooms[i]!.joinViaCode(roomCode);
        await joinerRooms[i]!.seatAt(i + 1);
      }
      // The last seat is another page's receipt.
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色', BROADCAST_SETTLE_MS);

      // Clearing seats unseats everyone but keeps them in the room; all six re-seat.
      // 清空座位？ submits room.seat.clear (hostManagementActions.ts:336-345,
      // roomSeatCommandClient.ts:64); the host's blocked reason is its own receipt's state.
      await hostRoom.clickRoomActionAndConfirm(
        TESTIDS.roomClearSeatsButton,
        '清空座位？',
        'room.seat.clear',
      );
      await hostRoom.expectHostTaskBlockedReason(
        TESTIDS.assignRolesButton,
        '座位尚未坐满（还差 6 人）',
      );
      await hostRoom.seatAt(0);
      for (let i = 0; i < joinerRooms.length; i += 1) {
        await joinerRooms[i]!.seatAt(i + 1);
      }
      await hostRoom.expectRoomAction(TESTIDS.assignRolesButton, '分配角色', BROADCAST_SETTLE_MS);
      // Seated players see the current lobby status above the seats.
      await expect(joinerPages[0]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
        '座位已满，等待房主分配角色',
        { timeout: BROADCAST_SETTLE_MS },
      );

      await assignWords(hostRoom);
      await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveCount(0);
      // Every real player views their own word card on their own page.
      const cards: string[] = [];
      for (const page of joinerPages) {
        await openWordCard(page, BROADCAST_SETTLE_MS);
        cards.push(await page.getByTestId(TESTIDS.undercoverWord).innerText());
        await confirmWordCard(page);
      }
      await hostRoom.expectHostTaskBlockedReason(TESTIDS.startGameButton, VIEWING_PROGRESS_PATTERN);
      // The host's viewing phase is synced (assignWords).
      await openWordCard(hostPage, UI_SETTLE_MS);
      cards.unshift(await hostPage.getByTestId(TESTIDS.undercoverWord).innerText());
      const hostViewed = await confirmWordCard(hostPage);
      expect(cards.filter((word) => word === '你是白板')).toHaveLength(1);
      // The host's own view is the last one; its receipt carries the 6/6 state.
      await expect(
        hostRoom.actionZone.getByTestId(TESTIDS.startGameButton),
        hostViewed.uiMessage('开始游戏 offered'),
      ).toHaveAccessibleName('开始游戏');
      // 开始游戏 submits undercover.game.begin (useUndercoverRoundControls.ts:250).
      const begun = await hostRoom.startGame();
      // PR-B G-1: the speaking order is resident in the bottom panel
      // for everyone once the round is ongoing (server round state).
      const speakingOrder = hostPage.getByTestId(TESTIDS.actionMessage);
      await expect(speakingOrder, begun.uiMessage('the speaking order')).toHaveText(
        /^本轮从 \d+ 号起按座位顺序发言$/,
      );
      const speakingOrderText = await speakingOrder.innerText();
      await expect(joinerPages[0]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
        speakingOrderText,
        { timeout: BROADCAST_SETTLE_MS },
      );
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      await openWordCard(hostPage, UI_SETTLE_MS);
      await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveText(cards[0]!);
      await hostPage.reload();
      await hostRoom.waitForReady('other');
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
        const question = await readPromptText(hostPage, `让${seat + 1}号出局？`);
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
        }
        // The confirm key ignores presses for a moment after it appears.
        await expect(confirmKey).toHaveAttribute('data-armed', 'true');
        // 揭晓并出局 submits undercover.round.reveal (useUndercoverRoundControls.ts:193-201). The
        // first one is held at the socket so the in-flight keys can be asserted before release.
        const revealed =
          seat === civilians[0]!.seat
            ? (
                await Promise.all([
                  (async () => {
                    // Registered before the press below: only a type with a waiter is held.
                    const heldReveal = await revealGate.waitForHeld(
                      'undercover.round.reveal',
                      UI_SETTLE_MS,
                    );
                    await expect(confirmKey).toBeDisabled();
                    await expect(cancelKey).toBeDisabled();
                    heldReveal.release();
                  })(),
                  awaitCommit(hostPage, 'undercover.round.reveal', confirmKey),
                ])
              )[1]
            : await awaitCommit(hostPage, 'undercover.round.reveal', confirmKey);
        await expect(zone, revealed.uiMessage('the question answered')).not.toHaveAttribute(
          'data-zone-state',
          'confirm',
        );
        // Revealed civilians read 「已出局 · 平民」; civilians still in play carry no label.
        for (const [index, civilian] of civilians.entries()) {
          const label = hostPage.getByTestId(TESTIDS.seatSecondaryLabel(civilian.seat));
          if (index <= eliminatedIndex)
            await expect(label, revealed.uiMessage('the revealed label')).toHaveText(
              '已出局 · 平民',
            );
          else await expect(label).toHaveCount(0);
        }
        if (seat === 0 && civilians[civilians.length - 1]?.seat !== 0) {
          await openWordCard(hostPage, UI_SETTLE_MS);
          await expect(hostPage.getByTestId(TESTIDS.undercoverWord)).toHaveText(cards[0]!);
          await closeWordCard(hostPage);
        }
      }
      // The conclusion lives in the shared review （本局复盘）: a seated player
      // opens it from the shared actions surface and exports the one-page report image.
      // The last reveal ended the round; the joiner sees it as a broadcast.
      const reviewPage = joinerPages[0]!;
      await (
        await new RoomPage(reviewPage).roomAction(TESTIDS.roomReviewOpenButton, BROADCAST_SETTLE_MS)
      ).click();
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
      await expect(endedZone.getByTestId(TESTIDS.roomReviewOpenButton)).toBeVisible();
      await expect(endedZone.getByTestId(TESTIDS.restartButton)).toBeVisible();
      await hostPage.screenshot({
        path: testInfo.outputPath(`undercover-ended-${viewport.width}.png`),
      });
      expect(
        await hostPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      // 重新开始 submits undercover.game.restart (useUndercoverRoundControls.ts:36).
      const restarted = await hostRoom.returnToLobby();
      // The review belongs to the concluded round: it is gone after reset. The joiner's lobby
      // status is the positive sync point before the absence check.
      await expect(reviewPage.getByTestId(TESTIDS.actionMessage)).toHaveText(
        '座位已满，等待房主分配角色',
        { timeout: BROADCAST_SETTLE_MS },
      );
      await new RoomPage(reviewPage).expectRoomActionAbsent(TESTIDS.roomReviewOpenButton);
      for (const { seat } of civilians) {
        await expect(
          hostPage.getByTestId(TESTIDS.seatSecondaryLabel(seat)),
          restarted.uiMessage('the elimination labels cleared'),
        ).toHaveCount(0);
      }
      await assignWords(hostRoom);
      // Joiners first, the host last: the host's own receipt then carries the 6/6 state.
      for (const page of joinerPages) {
        await openWordCard(page, BROADCAST_SETTLE_MS);
        await confirmWordCard(page);
      }
      await openWordCard(hostPage, UI_SETTLE_MS);
      await confirmWordCard(hostPage);
      await hostRoom.startGame();
      await hostRoom.expectMenuClosed();
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      // 取消 sends nothing.
      await hostRoom.clickRoomAction(TESTIDS.restartButton);
      await pressPromptButton(hostPage, {
        title: '重新开始？',
        buttonIndex: 0,
        buttonLabel: '取消',
        command: null,
      });
      await hostRoom.expectSeatPickHint(ELIMINATION_HINT);
      await hostRoom.returnToLobby();
    } finally {
      await revealGate.stop();
      await closeAll(fixture);
    }
  });
}
