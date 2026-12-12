import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS, REVIEW_CAPTURE_TIMEOUT_MS } from '../helpers/budgets';
import { awaitCommit } from '../helpers/command-frames';
import { downloadReviewImage } from '../helpers/image-sharing';
import {
  type GameSetupWithRolesResult,
  setupNPlayerGame,
  setupNPlayerGameWithRoles,
} from '../helpers/multi-player';
import {
  clickSeatAndConfirm,
  dismissPrompt,
  driveWolfVote,
  findAllRolePageIndices,
  findRolePageIndex,
  STEP_SUBMIT,
  viewLastNightInfo,
  waitForNightEnd,
  waitForRoleTurn,
  waitForStepAndSettle,
} from '../helpers/night-driver';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { runNightFlowLoop } from '../pages/NightFlowPage';
import { RoomPage } from '../pages/RoomPage';

/**
 * Werewolf Night E2E — Flow.
 *
 * Minimal-player night flows and settlement display verification:
 * - 2-player and 6-player smoke flows run to completion
 * - Verification: 2p death message shows the correct seat, and the host
 *   exports the night review （本局复盘） as an image;
 *   6p seer reveal shows the checked wolf
 *
 * Formerly night-2p.spec.ts, night-6p.spec.ts and night-verify.spec.ts.
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);
/**
 * Night Verification E2E
 *
 * Unlike the smoke tests (night-2p / night-6p) which only check "night ended",
 * these tests verify SPECIFIC outcomes:
 * - 2p: wolf targets villager → verify death message shows correct seat
 * - 6p: seer checks a known wolf → verify reveal dialog says "狼人"
 *
 * Uses setupNPlayerGameWithRoles() to capture role assignments, then drives
 * night actions with role awareness.
 */

test.describe('Werewolf Night — Flow Verification', () => {
  // -------------------------------------------------------------------------
  // 1. 2-player death verification
  // -------------------------------------------------------------------------
  test('2p: wolf kills villager → death message shows correct seat', async ({
    browser,
  }, testInfo) => {
    let setup: GameSetupWithRolesResult | undefined;
    try {
      setup = await setupNPlayerGameWithRoles(browser, {
        playerCount: 2,
        configureTemplate: async (config) => config.configure2Player(),
      });

      const { fixture, roleMap, roomCode } = setup;
      const pages = fixture.pages;

      // Identify wolf and villager
      const wolfIdx = findRolePageIndex(roleMap, '狼人');
      const villagerIdx = findRolePageIndex(roleMap, '平民');
      expect(wolfIdx, 'Wolf page should be identified').not.toBe(-1);
      expect(villagerIdx, 'Villager page should be identified').not.toBe(-1);

      const wolfPage = pages[wolfIdx]!;
      const villagerSeat = roleMap.get(villagerIdx)!.seat;
      const hostPage = pages[0];
      const hostSeat = roleMap.get(0)!.seat;
      const reviewRecipient = [...roleMap.values()].find((role) => role.seat !== hostSeat);
      if (reviewRecipient === undefined) {
        throw new Error('Expected a non-host player to authorize for the review');
      }

      // Wait for the wolf's step itself, settled: the room step flips
      // to wolfKill when the wolf's turn starts, and the settle waits
      // out the step audio — seat taps during audio are policy NOOPs,
      // so the click below must not land inside the audio window.
      // (The old gate polled the action-message copy, which rendered
      // only after the audio ended and so waited it out implicitly.)
      await test.step('Wolf step should become active', () =>
        waitForStepAndSettle(wolfPage, 'wolfKill'));

      // PR-B G-4: while the wolf acts, the non-actioner's bottom
      // panel names the step it is waiting on (same derived progress
      // as the progress line, so the two can never disagree). The wolf page reaching wolfKill
      // is the sync point; the villager renders the same broadcast.
      await expect(pages[villagerIdx]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
        '正在等待 狼人 行动',
        { timeout: BROADCAST_SETTLE_MS },
      );

      // Wolf clicks the villager's seat
      await test.step('Wolf vote should be confirmed', () =>
        clickSeatAndConfirm(wolfPage, villagerSeat));

      // Wait for night to end
      await test.step('Night should have ended', () => waitForNightEnd(pages));

      // Verify the death message mentions the correct seat number (1-based display)
      const expectedSeatDisplay = formatSeat(villagerSeat);

      // View last night info
      const infoText = await viewLastNightInfo(hostPage);
      const deathVisible = infoText.includes(expectedSeatDisplay);

      // Attach diagnostic info
      await testInfo.attach('2p-death-verify.txt', {
        body: [
          `Room: ${roomCode}`,
          `Wolf: page${wolfIdx} seat${roleMap.get(wolfIdx)!.seat}`,
          `Villager: page${villagerIdx} seat${villagerSeat}`,
          `Expected death: ${expectedSeatDisplay}号`,
          `Death visible: ${deathVisible}`,
          `Info text: ${infoText}`,
        ].join('\n'),
        contentType: 'text/plain',
      });

      expect(deathVisible, `Death message should mention ${expectedSeatDisplay}号`).toBe(true);

      await hostPage
        .screenshot()
        .then((buf) =>
          testInfo.attach('2p-death-result.png', { body: buf, contentType: 'image/png' }),
        );

      await test.step('host grants the review to the other player', async () => {
        // The first view of 昨夜信息: its 知道了 is the submit key of werewolf.lastNightInfo.confirm.
        await dismissPrompt(hostPage, {
          title: '昨夜信息',
          command: 'werewolf.lastNightInfo.confirm',
        });
        await new RoomPage(hostPage).clickRoomAction(TESTIDS.shareReviewButton);
        const shareModal = hostPage.getByTestId(TESTIDS.shareReviewModal);
        await expect(shareModal).toBeVisible();
        const recipientOption = shareModal.getByTestId(
          TESTIDS.shareReviewSeat(reviewRecipient.seat),
        );
        await recipientOption.click();
        await expect(recipientOption).toHaveAttribute('aria-checked', 'true');
        const receipt = await awaitCommit(
          hostPage,
          'werewolf.review.share',
          shareModal.getByTestId(TESTIDS.shareReviewConfirmButton),
        );
        await expect(shareModal, receipt.uiMessage('the grant dialog closed')).toHaveCount(0);
      });

      await test.step('host opens the night review and exports the report image', async () => {
        // The night report is the room's review （本局复盘）: the host opens it from the
        // lookup bar, passes the spoiler confirmation, and shares it from the dialog itself.
        await new RoomPage(hostPage).clickRoomAction(TESTIDS.roomReviewOpenButton);
        await pressPromptButton(hostPage, {
          title: '查看本局复盘？',
          buttonIndex: 1,
          buttonLabel: '查看',
          // The review key is an open key; its confirmation opens the dialog locally.
          command: null,
        });
        const review = hostPage.getByTestId(TESTIDS.roomReviewDialog);
        await expect(review).toContainText('🌙 第一夜 · 夜报');
        await expect(review).toContainText('人出局');
        await expect(review).toContainText('全员身份');
        const shareButton = review.getByTestId(TESTIDS.roomReviewShareButton);
        // The control reads its share label once the background capture is ready.
        await expect(shareButton).toContainText('保存／分享图片', {
          timeout: REVIEW_CAPTURE_TIMEOUT_MS,
        });
        await downloadReviewImage(shareButton, `werewolf-${roomCode}-1.png`);
        const closeButton = hostPage.getByTestId(TESTIDS.roomDialogCloseButton);
        await expect(closeButton).toHaveAccessibleName('关闭详情');
        await closeButton.click();
        await expect(review).toHaveCount(0);
      });
    } finally {
      if (setup) await closeAll(setup.fixture);
    }
  });

  // -------------------------------------------------------------------------
  // 2. 6-player seer check verification
  // -------------------------------------------------------------------------
  test('6p: seer checks wolf → reveal shows 狼人', async ({ browser }, testInfo) => {
    let setup: GameSetupWithRolesResult | undefined;
    try {
      setup = await setupNPlayerGameWithRoles(browser, {
        playerCount: 6,
        configureTemplate: async (config) => config.configure6Player(),
      });

      const { fixture, roleMap, roomCode } = setup;
      const pages = fixture.pages;

      // Identify roles
      const wolfIndices = findAllRolePageIndices(roleMap, '狼人');
      const seerIdx = findRolePageIndex(roleMap, '预言家');
      expect(wolfIndices.length, 'Should have wolf pages').toBeGreaterThan(0);
      expect(seerIdx, 'Seer page should be identified').not.toBe(-1);

      const seerPage = pages[seerIdx]!;
      // Pick a wolf to check — use the first wolf's seat
      const targetWolfIdx = wolfIndices[0]!;
      const targetWolfSeat = roleMap.get(targetWolfIdx)!.seat;

      // --- Phase 1: Drive wolf vote ---
      const firstWolfPage = pages[wolfIndices[0]!]!;
      await waitForStepAndSettle(firstWolfPage, 'wolfKill');
      await expect(firstWolfPage.getByTestId(TESTIDS.actionMessage)).toBeVisible();

      // Pick a non-wolf target for the kill
      const killTarget = [...roleMap.entries()].find(([, info]) => info.displayName !== '狼人');
      const killTargetSeat = killTarget ? killTarget[1].seat : 0;

      // All wolves vote on the same target
      await driveWolfVote(pages, wolfIndices, killTargetSeat);

      // --- Phase 2: Wait for seer's turn ---
      await test.step('Seer turn should appear during night', () =>
        waitForRoleTurn(seerPage, 'seerCheck', pages));

      // --- Phase 3: Seer checks a known wolf ---
      await test.step('Seer check should be confirmed', () =>
        clickSeatAndConfirm(seerPage, targetWolfSeat));

      const expectedRevealSeat = formatSeat(targetWolfSeat);
      // Wait for the reveal, not the preceding confirmation dialog.
      const revealText = await readPromptText(seerPage, '查验结果');

      // The reveal should mention the checked seat number and "狼人"
      expect(revealText, 'Reveal should contain seat number').toContain(expectedRevealSeat);
      expect(revealText, 'Reveal should say 狼人').toContain('狼人');

      // Dismiss the reveal
      await dismissPrompt(seerPage, { title: '查验结果', command: STEP_SUBMIT });

      // --- Phase 4: Wait for night to complete ---
      await test.step('Night should have ended', () => waitForNightEnd(pages));
      // NB: no day-phase assertion here — with sheriff election off
      // (helper default), the engine moves straight to Ended when
      // the night resolves (handleEndNight): the day is hosted in
      // person, and GameStatus.Day exists only for the election.

      // Attach diagnostic report
      await testInfo.attach('6p-seer-verify.txt', {
        body: [
          `Room: ${roomCode}`,
          `Roles: ${[...roleMap.entries()].map(([i, r]) => `p${i}=${r.displayName}(seat${r.seat})`).join(', ')}`,
          `Seer checked: seat${targetWolfSeat} (wolf)`,
          `Reveal text: ${revealText}`,
        ].join('\n'),
        contentType: 'text/plain',
      });

      await pages[0]
        .screenshot()
        .then((buf) =>
          testInfo.attach('6p-seer-result.png', { body: buf, contentType: 'image/png' }),
        );
    } finally {
      if (setup) await closeAll(setup.fixture);
    }
  });
});

/**
 * 2-Player Night Smoke E2E
 *
 * Verifies the simplest night flow (1 wolf + 1 villager) runs to completion.
 * Does NOT assert exact death results — that's covered by the game-engine Vitest
 * integration tests in packages/game-engine/src/games/werewolf/__tests__/boards/.
 */

test.describe('Werewolf Night — Flow 2-Player', () => {
  test('first night runs to completion', async ({ browser }, testInfo) => {
    const { fixture, roomCode, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });

    try {
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      // Verify night ended
      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], 'Night should complete').toContain(nightResult.phase);

      await room.screenshot(testInfo, 'night-2p-ended.png');

      // Attach diagnostic report
      await testInfo.attach('night-2p.txt', {
        body: [
          `Room: ${roomCode}`,
          `Phase: ${nightResult.phase}`,
          `Steps: ${nightResult.stepLog.join(' → ')}`,
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });
});

/**
 * 6-Player Night Smoke E2E
 *
 * Template: 2 wolves + seer + witch + hunter + 1 villager = 6
 * Validates multi-wolf voting and full role flow.
 * Does NOT assert exact death results.
 */

test.describe('Werewolf Night — Flow 6-Player', () => {
  test('6-player night flow with 2 wolves', async ({ browser }, testInfo) => {
    const { fixture, roomCode, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 6,
      configureTemplate: async (config) => config.configure6Player(),
    });

    try {
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 20,
      });

      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], '6-player night should complete').toContain(nightResult.phase);

      await room.screenshot(testInfo, 'night-6p-ended.png');

      await testInfo.attach('night-6p.txt', {
        body: [
          `Room: ${roomCode}`,
          `Template: 2狼 + 预言家 + 女巫 + 猎人 + 1村民`,
          `Phase: ${nightResult.phase}`,
          `Steps: ${nightResult.stepLog.join(' → ')}`,
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });
});
