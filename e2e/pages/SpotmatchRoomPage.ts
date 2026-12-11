import { expect } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { SPOTMATCH_NEXT_CARD_OWN_MS } from '../helpers/budgets';
import { awaitCommit, type CommitReceipt, isGameRestart } from '../helpers/command-frames';
import { pressPromptButton } from '../helpers/prompts';
import { HomePage } from './HomePage';
import { RoomPage } from './RoomPage';

export class SpotmatchRoomPage extends RoomPage {
  async createTwoPlayerRoom() {
    await new HomePage(this.page).clickCreateRoom('spotmatch');
    const decrement = this.page.getByTestId(
      TESTIDS.gameConfigFieldDecrement('spotmatch', 'numberOfPlayers'),
    );
    await decrement.click();
    await decrement.click();
    await this.page
      .getByTestId(TESTIDS.gameConfigFieldOption('spotmatch', 'cardsPerPlayer', '5'))
      .click();
    await this.page.getByTestId(TESTIDS.gameConfigSubmit('spotmatch')).click();
    await this.waitForReady('created');
  }

  async ownInstance() {
    return this.page.getByTestId(TESTIDS.spotmatchOwnCard).getAttribute('data-instance-id');
  }

  /** Spotmatch has no role deal: the lobby offers 开始游戏 again. */
  override async returnToLobby(): Promise<CommitReceipt> {
    await this.clickRoomAction(TESTIDS.restartButton);
    const receipt = await pressPromptButton(this.page, {
      title: '重新开始？',
      buttonIndex: 1,
      buttonLabel: '重新开始',
      command: isGameRestart,
    });
    if (receipt === null) throw new Error('[FAIL-FAST] the restart declared a command');
    await this.expectRoomAction(TESTIDS.startGameButton, '开始游戏');
    return receipt;
  }

  /**
   * Claim with the matching symbol (`spotmatch.card.claim`). After a success the whole table
   * keeps the previous central card for the success pause, so the new one shows only after it.
   */
  async playCorrectCard(): Promise<CommitReceipt> {
    const central = this.page.getByTestId(TESTIDS.spotmatchCentralCard);
    const own = this.page.getByTestId(TESTIDS.spotmatchOwnCard);
    await expect
      .poll(() =>
        own.evaluate((card) =>
          Array.from(card.querySelectorAll('button')).every((button) => !button.disabled),
        ),
      )
      .toBe(true);
    const centralSymbols = await central.evaluate((card) =>
      Array.from(card.querySelectorAll('[data-symbol-id]'), (node) =>
        Number(node.getAttribute('data-symbol-id')),
      ),
    );
    const ownSymbols = await own.evaluate((card) =>
      Array.from(card.querySelectorAll('[data-symbol-id]'), (node) =>
        Number(node.getAttribute('data-symbol-id')),
      ),
    );
    const symbol = ownSymbols.find((value) => centralSymbols.includes(value));
    if (symbol === undefined) throw new Error('Rendered cards have no match');
    const old = await central.getAttribute('data-instance-id');
    if (old === null) throw new Error('[FAIL-FAST] The central card has no instance id');
    const receipt = await awaitCommit(
      this.page,
      'spotmatch.card.claim',
      own.getByTestId(TESTIDS.spotmatchSymbol(symbol)),
    );
    await expect(
      central,
      receipt.uiMessage('a new central card after the pause'),
    ).not.toHaveAttribute('data-instance-id', old, { timeout: SPOTMATCH_NEXT_CARD_OWN_MS });
    return receipt;
  }

  async expectCardsFit() {
    for (const id of [TESTIDS.spotmatchCentralCard, TESTIDS.spotmatchOwnCard]) {
      const card = this.page.getByTestId(id);
      await expect(card).toBeInViewport({ ratio: 1 });
      const geometry = await card.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const symbols = Array.from(element.querySelectorAll('[data-symbol-id]'), (node) =>
          node.getBoundingClientRect(),
        );
        return {
          isLandscape: bounds.width > bounds.height,
          count: symbols.length,
          minTarget: Math.min(...symbols.map((box) => Math.min(box.width, box.height))),
          inBounds: symbols.every(
            (box) =>
              box.left >= bounds.left &&
              box.top >= bounds.top &&
              box.right <= bounds.right &&
              box.bottom <= bounds.bottom,
          ),
          overlap: symbols.some((a, index) =>
            symbols
              .slice(index + 1)
              .some(
                (b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
              ),
          ),
        };
      });
      expect(geometry.count).toBe(8);
      expect(geometry.minTarget).toBeGreaterThanOrEqual(44);
      expect(geometry.isLandscape).toBe(true);
      expect(geometry.inBounds).toBe(true);
      expect(geometry.overlap).toBe(false);
    }
  }

  /**
   * Assert both result rows are fully on screen: inside the viewport, and above the action zone
   * when the viewer has something to do there.
   */
  async expectResultsFit() {
    const viewport = this.page.viewportSize();
    if (viewport === null) throw new Error('Spotmatch result checks require a viewport');
    const zone = this.actionZone;
    const zoneBounds = (await zone.isVisible()) ? await zone.boundingBox() : null;
    const bottomLimit = zoneBounds?.y ?? viewport.height;
    const rows = await this.page.getByTestId(TESTIDS.spotmatchResult).evaluate((element) =>
      Array.from(element.querySelectorAll('li'), (row) => {
        const bounds = row.getBoundingClientRect();
        return { top: bounds.top, bottom: bounds.bottom };
      }),
    );
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.top >= 0 && row.bottom <= bottomLimit)).toBe(true);
  }
}
