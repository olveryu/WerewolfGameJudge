/** Pictionary configuration interactions used by browser-level game flows. */

import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { ROUTE_CHUNK_LOAD_MS } from '../helpers/budgets';

type PictionaryDurationField =
  'stageLimitSeconds' | 'transitionDurationSeconds' | 'galleryItemDurationSeconds';

const PLAYER_COUNT = TESTIDS.gameConfigField('pictionary', 'numberOfPlayers');
const SUBMIT = TESTIDS.gameConfigSubmit('pictionary');

function durationOption(field: PictionaryDurationField, value: number): string {
  return TESTIDS.gameConfigFieldOption('pictionary', field, String(value));
}

/** Operates the Pictionary create-room configuration screen. */
export class PictionaryConfigPage {
  constructor(private readonly page: Page) {}

  /** Wait until the create form has loaded with its authoritative defaults. */
  async waitForCreateMode(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.configScreenRoot)).toBeVisible({
      timeout: ROUTE_CHUNK_LOAD_MS,
    });
    await expect(this.page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('画画接龙设置');
    await expect(this.page.getByTestId(PLAYER_COUNT)).toHaveValue('6');
    await expect(
      this.page.getByTestId(durationOption('galleryItemDurationSeconds', 5)),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(this.page.getByTestId(SUBMIT)).toHaveText('创建房间');
  }

  /** Use immediate handoffs and the default gallery interval. */
  async configureFourPlayerManualGame(): Promise<void> {
    await expect(
      this.page.getByTestId(TESTIDS.gameConfigFieldOption('pictionary', 'wordSource', 'normal')),
    ).toHaveAttribute('aria-checked', 'true');
    await this.page
      .getByTestId(TESTIDS.gameConfigFieldOption('pictionary', 'wordSource', 'free'))
      .click();
    const decrementButton = this.page.getByTestId(
      TESTIDS.gameConfigFieldDecrement('pictionary', 'numberOfPlayers'),
    );
    await expect(decrementButton).toHaveAccessibleName('减少人数');
    await decrementButton.click();
    await decrementButton.click();
    await expect(this.page.getByTestId(PLAYER_COUNT)).toHaveValue('4');

    await this.selectDuration('transitionDurationSeconds', 0);
  }

  /** Submit the form and create the room. */
  async createRoom(): Promise<void> {
    await this.page.getByTestId(SUBMIT).click();
  }

  /** Bring a duration stop into view before checking the fixed footer. */
  async scrollToDuration(field: PictionaryDurationField, value: number): Promise<void> {
    await this.page.getByTestId(durationOption(field, value)).scrollIntoViewIfNeeded();
  }

  /** Check both the selected tick and the displayed seconds. */
  async selectDuration(field: PictionaryDurationField, value: number): Promise<void> {
    const option = this.page.getByTestId(durationOption(field, value));
    await option.click();
    await expect(option).toHaveAttribute('aria-pressed', 'true');
    await expect(this.page.getByTestId(TESTIDS.gameConfigField('pictionary', field))).toHaveText(
      `${value} 秒`,
    );
  }
}
