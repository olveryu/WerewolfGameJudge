import {
  TEMPLATE_CATEGORY_LABELS,
  type TemplateCategory,
} from '@game-judge/game-engine/games/werewolf/public';
import { expect, type Locator, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { ROUTE_CHUNK_LOAD_MS } from '../helpers/budgets';
import { waitForPageChange } from '../helpers/waits';

/**
 * BoardPickerPage Page Object
 *
 * Encapsulates BoardPicker screen interactions:
 * - Waiting for the screen to be visible
 * - Selecting a preset template by name
 * - Opening a board's strategy
 *
 * The BoardPicker is the intermediate screen between Home and Config.
 * After clicking "创建房间", users land here to browse / select a preset.
 */
export class BoardPickerPage {
  constructor(private readonly page: Page) {}

  // ---------------------------------------------------------------------------
  // Assertions / Waits
  // ---------------------------------------------------------------------------

  /** Wait until the board picker screen is visible. */
  async waitForReady() {
    await expect(this.page.getByTestId(TESTIDS.boardPickerScreenRoot)).toBeVisible({
      timeout: ROUTE_CHUNK_LOAD_MS,
    });
    await waitForPageChange(this.page);
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  /**
   * Select a preset template by name: expand its card, then press "以此为基础".
   *
   * The picker defaults to the Classic tab, so a card in another category is
   * rendered only after its `category` tab is pressed.
   */
  async selectTemplate(name: string, category?: TemplateCategory) {
    if (category !== undefined) await this.showCategory(category);
    const cardHeader = this.page.getByTestId(TESTIDS.boardCardHeader(name));
    await expect(cardHeader).toContainText(name);
    await cardHeader.click();
    // The head is the summary of the card's fold: the fold (its parent) carries the open state.
    await expect
      .poll(() => cardHeader.evaluate((head) => head.parentElement?.hasAttribute('open') === true))
      .toBe(true);

    const selectButton = this.page.getByTestId(TESTIDS.boardCardSelectButton(name));
    await expect(selectButton).toHaveText('以此为基础');
    await selectButton.click();
  }

  /**
   * Expand a board's card and open its strategy; returns the strategy panel. A card outside the
   * current tab is reached through its `category` tab, as in `selectTemplate`.
   */
  async openStrategy(name: string, category?: TemplateCategory): Promise<Locator> {
    if (category !== undefined) await this.showCategory(category);
    const cardHeader = this.page.getByTestId(TESTIDS.boardCardHeader(name));
    await cardHeader.click();
    // The head is the summary of the card's fold: the fold (its parent) carries the open state.
    await expect
      .poll(() => cardHeader.evaluate((head) => head.parentElement?.hasAttribute('open') === true))
      .toBe(true);
    const strategyButton = this.page.getByTestId(TESTIDS.boardCardStrategyButton(name));
    await expect(strategyButton).toHaveText('查看攻略');
    await strategyButton.click();
    const panel = this.page.getByTestId(TESTIDS.boardStrategyPanel);
    await expect(panel).toContainText(`${name} · 攻略`);
    return panel;
  }

  /** Press a category tab: the picker renders only the current tab's cards. */
  private async showCategory(category: TemplateCategory) {
    const tab = this.page.getByTestId(TESTIDS.boardPickerCategoryTab(category));
    await expect(tab).toContainText(TEMPLATE_CATEGORY_LABELS[category]);
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
  }

  /**
   * Select the default template ("预女猎白") — convenience shortcut.
   */
  async selectDefaultTemplate() {
    await this.selectTemplate('预女猎白');
  }
}
