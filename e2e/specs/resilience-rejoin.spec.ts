import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, expect, test } from '../fixtures/app.fixture';
import { NIGHT_STEP_WAIT_MS, ROOM_DIRECTORY_LOOKUP_MS } from '../helpers/budgets';
import { ensureAnonLogin } from '../helpers/home';
import { setupNPlayerGame } from '../helpers/multi-player';
import { waitForStepAndSettle } from '../helpers/night-driver';
import { resumeNarrationIfRequired } from '../helpers/resilience';
import { gotoWithRetry } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';
import { runNightFlowLoop } from '../pages/NightFlowPage';
import { RoomPage } from '../pages/RoomPage';

/**
 * Rejoin E2E Tests (Host & Player)
 *
 * Verifies that both host and player can:
 * 1. Rejoin an ongoing game after page reload (simulates browser close/reopen)
 * 2. Continue and complete the first night after rejoin
 *
 * Host rejoin path:  reload → home → "最近房间" → RoomScreen → 「游戏已恢复」 gate → night completes
 * Player rejoin path: reload → home → "进入房间" → enter code → RoomScreen (no gate) → night completes
 *
 * The page leaves once the night is past its opening narration and waiting on its one step
 * (the two-player template's `wolfKill`), so the rejoin lands on a running, actionable night.
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

/** The two-player template (ConfigPage.configure2Player: one wolf, one villager) has one step. */
const REJOIN_STEP = 'wolfKill';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** The night is past its opening narration and waiting on {@link REJOIN_STEP}. */
async function waitForRejoinStep(hostPage: Page): Promise<void> {
  await waitForStepAndSettle(hostPage, REJOIN_STEP, NIGHT_STEP_WAIT_MS);
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test.describe('Resilience — Rejoin during ongoing game', () => {
  test('host rejoin: reload mid-night → 最近房间 → complete night', async ({
    browser,
  }, testInfo) => {
    // Step 1: Setup 2-player game and start night
    const { fixture, roomCode, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });

    try {
      // Step 2: The night is running at its step, past the opening narration
      await waitForRejoinStep(hostPage);

      await hostPage
        .screenshot()
        .then((s) =>
          testInfo.attach('host-rejoin-01-pre-reload.png', { body: s, contentType: 'image/png' }),
        );

      // Step 3: Simulate host page close & reopen (navigate to home)
      await gotoWithRetry(hostPage, '/');
      await ensureAnonLogin(hostPage);

      // Step 4: Click "最近房间" to open recent rooms modal, then click the room
      const returnBtn = hostPage.getByTestId(TESTIDS.homeReturnLastGameButton);
      await expect(returnBtn).toContainText('最近房间');
      await returnBtn.click();

      // The sheet looks the room up over HTTP (RecentRoomsSheet `checkRecentRoom`) and enables
      // the row once it is online.
      const joinBtn = hostPage.getByTestId(TESTIDS.recentRoomJoin(roomCode));
      await expect(joinBtn).toBeEnabled({ timeout: ROOM_DIRECTORY_LOOKUP_MS });
      await joinBtn.click();
      await waitForRoomScreenReady(hostPage, { entry: 'other' });

      await hostPage
        .screenshot()
        .then((s) =>
          testInfo.attach('host-rejoin-02-back-in-room.png', { body: s, contentType: 'image/png' }),
        );

      // Step 5: An in-game werewolf host always gets the 「游戏已恢复」 gate on re-entry
      await resumeNarrationIfRequired(hostPage, { gameType: 'werewolf', isHost: true });

      // Step 6: Continue night flow to completion
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      // Step 7: Verify night ended
      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], 'Night should complete after host rejoin').toContain(
        nightResult.phase,
      );

      await room.screenshot(testInfo, 'host-rejoin-03-night-ended.png');

      await testInfo.attach('host-rejoin.txt', {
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

  test('player rejoin: reload mid-night → enter room code → complete night', async ({
    browser,
  }, testInfo) => {
    // Step 1: Setup 2-player game and start night
    const { fixture, roomCode, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });
    const joinerPage = joinerPages[0]!;

    try {
      // Step 2: The night is running at its step, past the opening narration
      await waitForRejoinStep(hostPage);

      await joinerPage.screenshot().then((s) =>
        testInfo.attach('player-rejoin-01-pre-reload.png', {
          body: s,
          contentType: 'image/png',
        }),
      );

      // Step 3: Simulate player page close & reopen (navigate to home)
      await gotoWithRetry(joinerPage, '/');
      await ensureAnonLogin(joinerPage);

      // Step 4: Re-enter room via room code
      await new RoomPage(joinerPage).joinViaCode(roomCode);

      await joinerPage.screenshot().then((s) =>
        testInfo.attach('player-rejoin-02-back-in-room.png', {
          body: s,
          contentType: 'image/png',
        }),
      );

      // Step 5: Back on the room screen (joinViaCode waited for it and the live link); a player
      // never gets the resume gate.
      await expect(joinerPage.getByTestId(TESTIDS.roomScreenRoot)).toBeVisible();
      await resumeNarrationIfRequired(joinerPage, { gameType: 'werewolf', isHost: false });

      // Step 6: Continue night flow to completion
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      // Step 7: Verify night ended
      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], 'Night should complete after player rejoin').toContain(
        nightResult.phase,
      );

      await room.screenshot(testInfo, 'player-rejoin-03-night-ended.png');

      await testInfo.attach('player-rejoin.txt', {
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
