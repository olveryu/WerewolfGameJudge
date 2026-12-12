import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, expect, test } from '../fixtures/app.fixture';
import { AUDIO_ACK_EMIT_MS, BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { setupNPlayerGame } from '../helpers/multi-player';
import { ConfigPage } from '../pages/ConfigPage';
import { runNightFlowLoop } from '../pages/NightFlowPage';
import { RoomPage } from '../pages/RoomPage';

/**
 * Restart & Settings E2E Tests
 *
 * - restart: After first night -> restart -> second night completes
 * - settings: Template change via settings affects seat count
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(180_000);

test.describe('Resilience — Restart & Settings', () => {
  test('restart after first night completes successfully', async ({ browser }, testInfo) => {
    const { fixture, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 2,
      configureTemplate: async (config) => config.configure2Player(),
    });

    try {
      // Run first night
      const firstNight = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      const room = new RoomPage(hostPage);
      await room.screenshot(testInfo, 'restart-01-first-night-done.png');

      // The phase flip queued the night-end announcement in the same state write, so it is
      // still playing now — and the engine rejects terminal commands while audio plays, with no
      // client retry. The header's narration anchor turns idle when the host's audio ack commits
      // (the server-side gate lifting), as in viewLastNightInfo; a host waits it out.
      await expect(hostPage.getByTestId(TESTIDS.roomHeader)).toHaveAttribute(
        'data-narration',
        'idle',
        { timeout: AUDIO_ACK_EMIT_MS },
      );

      // Confirm restart (`werewolf.game.restart`), then set the game up again.
      await room.returnToLobby();
      await room.screenshot(testInfo, 'restart-02-after-restart.png');

      // Every page is back in the seated lobby (GameStatus.Seated) — the restart broadcast,
      // synced on the host's restart receipt.
      for (const page of fixture.pages) {
        await new RoomPage(page).expectPhase('Seated', BROADCAST_SETTLE_MS);
      }

      // Re-run the full game setup: prepare -> view -> start
      await room.prepareRoles();

      for (const page of fixture.pages) {
        await new RoomPage(page).viewRole();
      }

      await room.startGame();

      // Run second night
      const secondNight = await runNightFlowLoop(fixture.pages, testInfo, {
        screenshotInterval: 10,
      });

      await room.screenshot(testInfo, 'restart-03-second-night-done.png');

      expect(['Day', 'Ended'], 'Second night after restart should complete').toContain(
        secondNight.phase,
      );

      await testInfo.attach('restart.txt', {
        body: [
          '=== FIRST NIGHT ===',
          `Phase: ${firstNight.phase}`,
          `Steps: ${firstNight.stepLog.join(' → ')}`,
          '',
          '=== SECOND NIGHT ===',
          `Phase: ${secondNight.phase}`,
          `Steps: ${secondNight.stepLog.join(' → ')}`,
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });

  test('settings change affects seat count', async ({ browser }, testInfo) => {
    // Create with 2-player, then change to 3-player via settings
    const { fixture, hostPage } = await setupNPlayerGame(browser, {
      playerCount: 1, // solo host for settings test
      configureTemplate: async (config) => config.configure2Player(),
      startGame: false,
    });

    try {
      const room = new RoomPage(hostPage);

      // Verify initial seat count
      await room.expectSeatCount(2);

      // Open settings
      await room.openSettings();

      // Wait for save mode (edit config)
      const config = new ConfigPage(hostPage);
      await config.waitForEditDialog();

      // Add 1 villager to go from 2 -> 3 players
      // Villager is a bulk-stepper role; use increase stepper
      await config.increaseStepper('villager', 1);

      // Save
      await config.clickSave();
      await room.waitForReady('other');

      // Verify seat count changed
      await room.expectSeatCount(3);

      await room.screenshot(testInfo, 'settings-seat-count.png');

      await testInfo.attach('settings.txt', {
        body: [
          'Initial seats: 2',
          'After settings change: 3',
          'Change: +1 villager (villager1)',
        ].join('\n'),
        contentType: 'text/plain',
      });
    } finally {
      await closeAll(fixture);
    }
  });
});
