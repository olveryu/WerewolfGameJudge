import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, expect, test } from '../fixtures/app.fixture';
import { NIGHT_STEP_WAIT_MS } from '../helpers/budgets';
import { setupNPlayerGame } from '../helpers/multi-player';
import { readRoomStep, waitForRoomStep } from '../helpers/night-driver';
import { linkStatusBanner, waitForLinkLive } from '../helpers/waits';
import { runNightFlowLoop } from '../pages/NightFlowPage';
import { RoomPage } from '../pages/RoomPage';

/**
 * WebSocket snapshot recovery E2E tests.
 *
 * Verifies that a player can recover authoritative game state after a network
 * interruption (simulated via Playwright's `context.setOffline(true/false)`).
 *
 * Flow:
 * 1. Setup 2-player game, start night
 * 2. Advance night partially (wolf votes, etc.)
 * 3. Simulate player network disconnect (setOffline)
 * 4. Wait, then restore network
 * 5. Player should recover through correlated WebSocket state sync
 * 6. Night should complete normally
 *
 * This is distinct from rejoin.spec.ts which tests full page reload.
 * This test exercises the auto-heal path: network drops -> WebSocket reconnects
 * -> STATE_SYNC_RESPONSE applies the authoritative snapshot -> state restored.
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

/**
 * The step the disconnect lands on: the two-player template (one wolf, one villager,
 * ConfigPage.configure2Player) has a single night step, and nobody acts before the cut, so
 * the night is still running there.
 */
const DISCONNECT_STEP = 'wolfKill';

/** Anchor the disconnect on a running night: the host's header shows {@link DISCONNECT_STEP}. */
async function waitForDisconnectStep(hostPage: Page): Promise<void> {
  if (!(await waitForRoomStep(hostPage, DISCONNECT_STEP, NIGHT_STEP_WAIT_MS))) {
    throw new Error(
      `[FAIL-FAST] the night did not reach ${DISCONNECT_STEP} within ${NIGHT_STEP_WAIT_MS}ms ` +
        `(step: ${await readRoomStep(hostPage)})`,
    );
  }
}

test.describe('Resilience — WebSocket state recovery after network interruption', () => {
  test('player recovers state after temporary network loss', async ({ browser }, testInfo) => {
    // Step 1: Setup 2-player game and start night
    const { fixture, roomCode, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });
    const joinerPage = joinerPages[0]!;
    const joinerContext = fixture.contexts[1]!; // joiner's BrowserContext

    try {
      // Step 2: The night is running at a known step
      await waitForDisconnectStep(hostPage);

      await joinerPage.screenshot().then((s) =>
        testInfo.attach('db-recovery-01-pre-disconnect.png', {
          body: s,
          contentType: 'image/png',
        }),
      );

      // Step 3: Simulate network disconnect on the player
      await joinerContext.setOffline(true);

      // Step 4: The disconnect registers at once: going offline drops the socket (linkReducer
      // `offline`) and any non-live link renders the banner (RoomStatusBars.tsx).
      await expect(linkStatusBanner(joinerPage)).toBeVisible();

      await joinerPage.screenshot().then((s) =>
        testInfo.attach('db-recovery-02-disconnected.png', {
          body: s,
          contentType: 'image/png',
        }),
      );

      // Step 5: Restore network
      await joinerContext.setOffline(false);

      // Step 6: Wait for reconnection and the authoritative socket state sync.
      await waitForLinkLive(joinerPage);
      await expect(
        joinerPage.getByTestId(TESTIDS.roomHeader),
        'the recovered snapshot is still the night the disconnect landed on',
      ).toHaveAttribute('data-step', DISCONNECT_STEP);

      await joinerPage.screenshot().then((s) =>
        testInfo.attach('db-recovery-03-reconnected.png', {
          body: s,
          contentType: 'image/png',
        }),
      );

      // Step 7: Continue night flow to completion
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      // Step 8: Verify night ended
      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], 'Night should complete after player state recovery').toContain(
        nightResult.phase,
      );

      await room.screenshot(testInfo, 'db-recovery-04-night-ended.png');

      await testInfo.attach('db-recovery-result.txt', {
        body: [
          `Room: ${roomCode}`,
          `Phase: ${nightResult.phase}`,
          `Steps: ${nightResult.stepLog.join(' -> ')}`,
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });

  test('both host and player recover after simultaneous offline', async ({ browser }, testInfo) => {
    // Step 1: Setup 2-player game and start night
    const { fixture, roomCode, hostPage, joinerPages } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });
    const joinerPage = joinerPages[0]!;
    const hostContext = fixture.contexts[0]!;
    const joinerContext = fixture.contexts[1]!;

    try {
      // Step 2: The night is running at a known step
      await waitForDisconnectStep(hostPage);

      await test.step('screenshot: pre-disconnect state', async () => {
        await hostPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-01-host-pre.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
        await joinerPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-01-joiner-pre.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
      });

      // Step 3: Disconnect BOTH host and joiner simultaneously
      await test.step('disconnect both host and player', async () => {
        await hostContext.setOffline(true);
        await joinerContext.setOffline(true);

        // Both links drop at once (linkReducer `offline` → RoomStatusBars banner).
        await expect(linkStatusBanner(hostPage)).toBeVisible();
        await expect(linkStatusBanner(joinerPage)).toBeVisible();

        await hostPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-02-host-disconnected.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
        await joinerPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-02-joiner-disconnected.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
      });

      // Step 4: Restore network on both (event-driven wait via subsequent waitForRoomScreenReady)
      await test.step('reconnect both host and player', async () => {
        await hostContext.setOffline(false);
        await joinerContext.setOffline(false);

        // Wait for both to reach live state
        await waitForLinkLive(hostPage);
        await waitForLinkLive(joinerPage);

        await hostPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-03-host-reconnected.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
        await joinerPage.screenshot().then((s) =>
          testInfo.attach('dual-offline-03-joiner-reconnected.png', {
            body: s,
            contentType: 'image/png',
          }),
        );
      });

      // Step 5: Continue night flow to completion
      const nightResult = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      // Step 6: Verify night ended
      const room = new RoomPage(hostPage);
      expect(['Day', 'Ended'], 'Night should complete after dual offline recovery').toContain(
        nightResult.phase,
      );

      await room.screenshot(testInfo, 'dual-offline-04-night-ended.png');

      await testInfo.attach('dual-offline-result.txt', {
        body: [
          `Room: ${roomCode}`,
          `Phase: ${nightResult.phase}`,
          `Steps: ${nightResult.stepLog.join(' -> ')}`,
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });
});
