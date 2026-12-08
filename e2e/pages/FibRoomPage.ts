import { expect, type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { confirmPrompt, pressPromptButton } from '../helpers/prompts';
import { RoomPage } from './RoomPage';

export type FibWordDetails = {
  readonly word: string;
  readonly definition: {
    readonly coreMeaning: string;
    readonly usageNote: string;
  } | null;
};

export type FibIdentity = FibWordDetails & {
  readonly role: '大聪明' | '老实人' | '瞎掰王';
};

/** FibKing-only actions layered over the shared room page object. */
export class FibRoomPage extends RoomPage {
  constructor(page: Page) {
    super(page);
  }

  async expectNoWerewolfOverlay(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.roomScreenRoot)).not.toContainText('小助手');
  }

  async expectPlayerCountHeading(playerCount: number): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.roomGameSummaryTitle)).toHaveText(
      `瞎掰王（${playerCount}人）`,
    );
  }

  async expectShareRoomCode(roomCode: string): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.qrCodeModal)).toContainText(`房间号 ${roomCode}`);
  }

  async openUserSettings(): Promise<void> {
    const userSettingsButton = this.page.getByTestId(TESTIDS.roomUserSettingsButton);
    await expect(userSettingsButton).toBeVisible();
    await userSettingsButton.click();
    await expect(this.page.getByTestId(TESTIDS.roomDialogCloseButton)).toBeVisible();
  }

  async returnFromUserSettings(): Promise<void> {
    await this.page.getByTestId(TESTIDS.roomDialogCloseButton).click();
    await this.waitForReady('host');
  }

  async expectOngoing(): Promise<void> {
    // The Ongoing phase has no status ribbon after the guidance redesign;
    // the host's reveal key in the action zone is the phase mark.
    await this.expectZoneAction(TESTIDS.fibRevealRoundButton, '公布答案');
  }

  async openRules(): Promise<void> {
    const roomUrl = this.page.url();
    await this.clickRoomAction(TESTIDS.fibRulesButton);
    await expect(this.page.getByTestId(TESTIDS.gameGuideScreenRoot('fibking'))).toBeVisible();
    await expect(this.page).toHaveURL(roomUrl);
  }

  async returnFromRules(): Promise<void> {
    await this.page.getByTestId(TESTIDS.roomDialogCloseButton).click();
    await expect(this.page.getByTestId(TESTIDS.gameGuideScreenRoot('fibking'))).not.toBeVisible();
  }

  async openShare(): Promise<void> {
    await this.clickRoomAction(TESTIDS.roomShareButton);
    await expect(this.page.getByTestId(TESTIDS.qrCodeModal)).toBeVisible();
  }

  async closeShare(): Promise<void> {
    const closeButton = this.page.getByTestId(TESTIDS.qrCodeCloseButton);
    await expect(closeButton).toHaveAccessibleName('关闭分享房间');
    await closeButton.click();
    await expect(this.page.getByTestId(TESTIDS.qrCodeModal)).not.toBeVisible();
  }

  async openConfig(): Promise<void> {
    await this.clickRoomAction(TESTIDS.roomSettingsButton);
    await expect(
      this.page.getByTestId(TESTIDS.gameConfigField('fibking', 'numberOfPlayers')),
    ).toBeVisible();
  }

  async startRound(): Promise<void> {
    await this.clickRoomAction(TESTIDS.assignRolesButton);
    await this.confirmRoomAction('分配角色？');
    await this.expectMenuClosed();
    await this.expectZoneAction(TESTIDS.roomViewIdentityButton, '查看身份');
  }

  /** Viewing phase: the host begins play once every seat has viewed. */
  async beginGame(): Promise<void> {
    await this.clickRoomAction(TESTIDS.startGameButton);
    await this.confirmRoomAction('开始游戏？');
    await this.expectOngoing();
  }

  /** Ongoing phase: the host taps the seat the guesser named and confirms it in the action zone. */
  async guessSeat(seat: number): Promise<void> {
    await this.getSeatTile(seat).click();
    await confirmPrompt(this.page, `指认${seat + 1}号为老实人？`);
    await expect(this.actionZone).not.toHaveAttribute('data-zone-state', 'confirm');
  }

  async expectSeatRoleLabel(seat: number, label: string): Promise<void> {
    // The role label renders in the tile wrapper, outside the pressable.
    await expect(this.page.getByTestId(TESTIDS.seatTile(seat))).toContainText(label);
  }

  async viewIdentity(): Promise<FibIdentity> {
    await (await this.viewIdentityButton()).click();
    await pressPromptButton(this.page, {
      title: '查看身份？',
      buttonIndex: 1,
      buttonLabel: '查看',
    });
    return this.readOpenIdentity();
  }

  async viewResult(): Promise<FibWordDetails> {
    await this.clickRoomAction(TESTIDS.fibViewResultButton);
    await pressPromptButton(this.page, {
      title: '查看结果？',
      buttonIndex: 1,
      buttonLabel: '查看',
    });
    const modal = this.page.getByTestId(TESTIDS.fibIdentityModal);
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId(TESTIDS.fibIdentityRole)).toHaveText('公开结果');
    return this.readOpenWordDetails();
  }

  /** Close the public view (查看结果, 观战视角): an introduction, closed by Escape like 关闭. */
  async closePublicView(): Promise<void> {
    const sheet = this.page.getByTestId(TESTIDS.fibIdentityModal);
    await expect(sheet).toBeVisible();
    await this.page.keyboard.press('Escape');
    await expect(sheet).not.toBeVisible();
  }

  /** Close the own identity reveal through 知道了, once its entrance has unlocked it. */
  async closeIdentity(): Promise<void> {
    const modal = this.page.getByTestId(TESTIDS.fibIdentityModal);
    const confirmButton = modal.getByTestId(TESTIDS.roleCardConfirmButton);
    await expect(confirmButton).toHaveText('知道了');
    await expect(confirmButton).not.toHaveAttribute('aria-disabled', 'true');
    await confirmButton.click();
    await expect(modal).not.toBeVisible();
  }

  /**
   * Viewing phase: closing the revealed card records the first view.
   */
  async confirmIdentityView(): Promise<void> {
    await this.closeIdentity();
  }

  async revealRound(): Promise<void> {
    await this.clickRoomAction(TESTIDS.fibRevealRoundButton);
    await this.confirmRoomAction('公布答案？');
    await this.expectMenuClosed();
    // The result is the ended round's identity card: a cell of the lookup bar.
    await this.expectRoomAction(TESTIDS.fibViewResultButton, '查看结果');
  }

  async redrawRound(): Promise<void> {
    await this.clickRoomAction(TESTIDS.fibRedrawRoundButton);
    await this.confirmRoomAction('重新抽词？');
    await expect(this.page.getByTestId(TESTIDS.fibPreparationStatus)).toBeVisible({
      timeout: 15_000,
    });
    await this.expectMenuClosed();
    await this.expectZoneAction(TESTIDS.roomViewIdentityButton, '查看身份');
  }

  async restartGame(): Promise<void> {
    await this.clickRoomAction(TESTIDS.restartButton);
    await pressPromptButton(this.page, {
      title: '重新开始？',
      buttonIndex: 1,
      buttonLabel: '重新开始',
    });
    await this.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');
  }

  async expectLobbySeatOperations(): Promise<void> {
    const menu = await this.openMenu();
    await expect(menu.getByTestId(TESTIDS.roomClearSeatsButton)).toBeVisible();
    await expect(menu.getByTestId(TESTIDS.roomShareButton)).toBeVisible();
    await this.closeMenu();
  }

  private async readOpenIdentity(): Promise<FibIdentity> {
    const modal = this.page.getByTestId(TESTIDS.fibIdentityModal);
    await expect(modal).toBeVisible();
    const roleText = await modal.getByTestId(TESTIDS.fibIdentityRole).textContent();
    if (roleText !== '大聪明' && roleText !== '老实人' && roleText !== '瞎掰王') {
      throw new Error(`Unknown Fib identity role: ${roleText ?? '<missing>'}`);
    }
    return { role: roleText, ...(await this.readOpenWordDetails()) };
  }

  private async readOpenWordDetails(): Promise<FibWordDetails> {
    const modal = this.page.getByTestId(TESTIDS.fibIdentityModal);
    const word = await modal.getByTestId(TESTIDS.fibIdentityWord).textContent();
    if (word === null || word.trim().length === 0) {
      throw new Error('Fib identity modal did not render a word');
    }
    const coreMeaningLocator = modal.getByTestId(TESTIDS.fibIdentityCoreMeaning);
    const usageNoteLocator = modal.getByTestId(TESTIDS.fibIdentityUsageNote);
    const [coreMeaningCount, usageNoteCount] = await Promise.all([
      coreMeaningLocator.count(),
      usageNoteLocator.count(),
    ]);
    if (coreMeaningCount !== usageNoteCount) {
      throw new Error('Fib identity modal rendered a partial definition');
    }
    if (coreMeaningCount === 0) {
      return { word, definition: null };
    }
    const [coreMeaning, usageNote] = await Promise.all([
      coreMeaningLocator.textContent(),
      usageNoteLocator.textContent(),
    ]);
    if (
      coreMeaning === null ||
      coreMeaning.trim().length === 0 ||
      usageNote === null ||
      usageNote.trim().length === 0
    ) {
      throw new Error('Fib identity modal rendered an empty definition field');
    }
    return { word, definition: { coreMeaning, usageNote } };
  }
}
