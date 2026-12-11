import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  SPOTMATCH_NEXT_CARD_OTHER_MS,
  SPOTMATCH_NEXT_CARD_OWN_MS,
} from '../helpers/budgets';
import { awaitCommit } from '../helpers/command-frames';
import { closeReviewDialog } from '../helpers/image-sharing';
import { SpotmatchRoomPage } from '../pages/SpotmatchRoomPage';

test.setTimeout(120_000);

for (const viewport of [
  { width: 320, height: 568 },
  { width: 375, height: 667 },
  { width: 390, height: 844 },
]) {
  test(`Spotmatch two real players finish on ${viewport.width}x${viewport.height}`, async ({
    browser,
  }, testInfo) => {
    const fixture = await createPlayerContexts(browser, 2);
    try {
      const hostPage = fixture.pages[0];
      const playerPage = fixture.pages[1]!;
      await Promise.all(fixture.pages.map((page) => page.setViewportSize(viewport)));
      const host = new SpotmatchRoomPage(hostPage);
      const player = new SpotmatchRoomPage(playerPage);
      await test.step('create and join with independent human contexts', async () => {
        await host.createTwoPlayerRoom();
        await host.seatAt(0);
        await player.joinViaCode(await host.getRoomCode());
        await player.seatAt(1);
        const begun = await host.startGame();
        await expect(
          hostPage.getByTestId(TESTIDS.spotmatchOwnCard),
          begun.uiMessage('the own card dealt'),
        ).toBeVisible();
        // The deal reaches the other page as the broadcast of the host's spotmatch.game.begin.
        await expect(playerPage.getByTestId(TESTIDS.spotmatchOwnCard)).toBeVisible({
          timeout: BROADCAST_SETTLE_MS,
        });
      });
      await test.step('two landscape cards fit, with eight separated accessible targets each', async () => {
        await host.expectCardsFit();
        await player.expectCardsFit();
        const screenshot = testInfo.outputPath(`cards-${viewport.width}.png`);
        await hostPage.screenshot({ path: screenshot });
        await testInfo.attach(`cards-${viewport.width}`, {
          path: screenshot,
          contentType: 'image/png',
        });
      });
      await test.step('one player updates the shared central without replacing the other top', async () => {
        const otherTop = await host.ownInstance();
        const hostCentral = hostPage.getByTestId(TESTIDS.spotmatchCentralCard);
        const centralBefore = await hostCentral.getAttribute('data-instance-id');
        if (centralBefore === null)
          throw new Error('[FAIL-FAST] The central card has no instance id');
        await player.playCorrectCard();
        // Positive sync point first: the host's page shows the claimed central card, which the
        // client holds back until the success pause ends; only then is "unchanged" meaningful.
        await expect(hostCentral).not.toHaveAttribute('data-instance-id', centralBefore, {
          timeout: SPOTMATCH_NEXT_CARD_OTHER_MS,
        });
        expect(await host.ownInstance()).toBe(otherTop);
      });
      await test.step('first empty shows final results for both viewers after the success pause', async () => {
        for (let index = 0; index < 4; index++) await host.playCorrectCard();
        // The last play replaces the entire stage rather than exposing another card.
        const central = hostPage.getByTestId(TESTIDS.spotmatchCentralCard);
        const own = hostPage.getByTestId(TESTIDS.spotmatchOwnCard);
        const centralNames = await central.evaluate((element) =>
          Array.from(element.querySelectorAll('[data-symbol-id]'), (node) =>
            Number(node.getAttribute('data-symbol-id')),
          ),
        );
        const targets = await own.evaluate((element) =>
          Array.from(element.querySelectorAll('button'), (button) => ({
            symbol: Number(button.dataset.symbolId),
            name: button.getAttribute('aria-label'),
          })),
        );
        const match = targets.find((target) => centralNames.includes(target.symbol));
        if (match === undefined) throw new Error('No final visible match');
        const finalClaim = await awaitCommit(
          hostPage,
          'spotmatch.card.claim',
          own.getByTestId(TESTIDS.spotmatchSymbol(match.symbol)),
        );
        // The result renders only after the success pause (SpotmatchRoomScreen.tsx).
        await expect(
          hostPage.getByTestId(TESTIDS.spotmatchResult),
          finalClaim.uiMessage('the final results after the success pause'),
        ).toContainText('率先出完', { timeout: SPOTMATCH_NEXT_CARD_OWN_MS });
        await expect(playerPage.getByTestId(TESTIDS.spotmatchResult)).toContainText('率先出完', {
          timeout: SPOTMATCH_NEXT_CARD_OTHER_MS,
        });
        await host.expectResultsFit();
        await player.expectResultsFit();
        const screenshot = testInfo.outputPath(`results-${viewport.width}.png`);
        await hostPage.screenshot({ path: screenshot });
        await testInfo.attach(`results-${viewport.width}`, {
          path: screenshot,
          contentType: 'image/png',
        });
      });
      await test.step('standard terminal management returns the room to lobby', async () => {
        // The review is the seated player's own key in the action zone, never a menu row.
        await player.expectZoneAction(TESTIDS.roomReviewOpenButton, '本局复盘');
        await player.actionZone.getByTestId(TESTIDS.roomReviewOpenButton).click();
        await expect(playerPage.getByTestId(TESTIDS.roomReviewDialog)).toContainText('率先出完');
        await expect(
          playerPage
            .getByTestId(TESTIDS.roomReviewDialog)
            .getByTestId(TESTIDS.roomReviewRosterRow(0)),
        ).toContainText('出对 5');
        await closeReviewDialog(playerPage);
        // Read once, it stays in the zone as a secondary key (用户 2026-12-05).
        await player.expectZoneAction(TESTIDS.roomReviewOpenButton, '本局复盘');
        await host.returnToLobby();
        await host.expectSeatCount(2);
      });
    } finally {
      await closeAll(fixture);
    }
  });
}
