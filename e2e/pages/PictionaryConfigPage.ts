/** Pictionary configuration interactions used by browser-level game flows. */

import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { ROUTE_CHUNK_LOAD_MS } from '../helpers/budgets';

type PictionaryDurationField =
  | 'drawingDurationSeconds'
  | 'guessDurationSeconds'
  | 'transitionDurationSeconds'
  | 'galleryItemDurationSeconds';

const PLAYER_COUNT = TESTIDS.gameConfigField('pictionary', 'numberOfPlayers');
const SUBMIT = TESTIDS.gameConfigSubmit('pictionary');

function durationOption(field: PictionaryDurationField, value: number | 'unlimited'): string {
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
    await expect(this.page.getByTestId(durationOption('guessDurationSeconds', 45))).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(
      this.page.getByTestId(durationOption('galleryItemDurationSeconds', 5)),
    ).toHaveAttribute('aria-checked', 'true');
    await expect(this.page.getByTestId(SUBMIT)).toHaveText('创建房间');
  }

  /** Configure manual drawing while retaining default text and gallery deadlines. */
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

    await this.selectDuration('drawingDurationSeconds', 'unlimited');
    await this.selectDuration('transitionDurationSeconds', 0);
  }

  /** Submit the form and create the room. */
  async createRoom(): Promise<void> {
    await this.page.getByTestId(SUBMIT).click();
  }

  private async selectDuration(
    field: PictionaryDurationField,
    value: number | 'unlimited',
  ): Promise<void> {
    const option = this.page.getByTestId(durationOption(field, value));
    await option.click();
    await expect(option).toHaveAttribute('aria-checked', 'true');
  }
}
