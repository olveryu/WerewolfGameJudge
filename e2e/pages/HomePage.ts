import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { FIRST_LOAD_TIMEOUT_MS } from '../helpers/budgets';
import { openJoinRoomDialog, startRoomCreation } from '../helpers/home';
import { waitForPageChange } from '../helpers/waits';

/**
 * HomePage Page Object
 *
 * Encapsulates all Home Screen interactions:
 * - Navigation tiles
 * - Login state verification
 * - Room creation / join entry points
 */
export class HomePage {
  constructor(private readonly page: Page) {}

  // ---------------------------------------------------------------------------
  // Selectors (single source of truth for testIDs)
  // ---------------------------------------------------------------------------

  private get enterRoomButton() {
    return this.page.getByTestId(TESTIDS.homeEnterRoomButton);
  }

  private get createRoomButton() {
    return this.page.getByTestId(TESTIDS.homeCreateRoomButton);
  }

  /** A fresh session has no room to return to: the recent row holds its empty slot. */
  private get recentRoomsEmptySlot() {
    return this.page.getByTestId(TESTIDS.homeRecentEmpty);
  }

  private get settingsButton() {
    return this.page.getByTestId(TESTIDS.homeSettingsButton);
  }

  // ---------------------------------------------------------------------------
  // Assertions
  // ---------------------------------------------------------------------------

  async expectNavigationTilesVisible() {
    await expect(this.enterRoomButton).toContainText('进入房间', {
      timeout: FIRST_LOAD_TIMEOUT_MS,
    });
    await expect(this.createRoomButton).toBeVisible();
    await expect(this.recentRoomsEmptySlot).toContainText('无记录');
    await expect(this.settingsButton).toBeVisible();
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async clickCreateRoom(gameType: GameType) {
    await startRoomCreation(this.page, gameType);
  }

  async clickJoinRoom() {
    await openJoinRoomDialog(this.page);
  }

  async clickSettings() {
    await this.settingsButton.click();
    await expect(this.page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('设置');
    await waitForPageChange(this.page);
  }
}
