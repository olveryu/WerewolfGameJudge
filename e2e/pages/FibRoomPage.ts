import { expect } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { FIB_PREPARATION_MS } from '../helpers/budgets';
import {
  awaitCommit,
  type CommitReceipt,
  isGameRestart,
  isRoleViewed,
} from '../helpers/command-frames';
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
    await this.waitForReady('other');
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

  /**
   * Deal a round (`fibking.roles.assign`): the server prepares the word before 查看身份 shows.
   */
  async startRound(): Promise<void> {
    const receipt = await this.submitRoomAction(
      TESTIDS.assignRolesButton,
      '分配角色？',
      'fibking.roles.assign',
    );
    await this.expectMenuClosed();
    await this.expectPreparedForViewing(receipt);
  }

  /** The prepared round offers 查看身份 (word preparation runs on the server after the deal). */
  private async expectPreparedForViewing(receipt: CommitReceipt): Promise<void> {
    const view = this.actionZone.getByTestId(TESTIDS.roomViewIdentityButton);
    await expect(view, receipt.uiMessage('the prepared round offers 查看身份')).toBeVisible({
      timeout: FIB_PREPARATION_MS,
    });
    await expect(view).toHaveAccessibleName('查看身份');
  }

  /** Viewing phase: the host begins play once every seat has viewed. */
  async beginGame(): Promise<void> {
    const receipt = await this.submitRoomAction(
      TESTIDS.startGameButton,
      '开始游戏？',
      'fibking.game.begin',
    );
    await expect(
      this.actionZone.getByTestId(TESTIDS.fibRevealRoundButton),
      receipt.uiMessage('the ongoing reveal key shown'),
    ).toBeVisible();
    await this.expectOngoing();
  }

  /** Ongoing phase: the host taps the seat the guesser named and confirms it in the action zone. */
  async guessSeat(seat: number): Promise<CommitReceipt> {
    await this.getSeatTile(seat).click();
    const receipt = await confirmPrompt(
      this.page,
      `指认${seat + 1}号为老实人？`,
      'fibking.round.guess',
    );
    if (receipt === null) throw new Error('[FAIL-FAST] the guess declared a command');
    await expect(this.actionZone, receipt.uiMessage('the confirmation closed')).not.toHaveAttribute(
      'data-zone-state',
      'confirm',
    );
    return receipt;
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
      command: null,
    });
    return this.readOpenIdentity();
  }

  async viewResult(): Promise<FibWordDetails> {
    await this.clickRoomAction(TESTIDS.fibViewResultButton);
    await pressPromptButton(this.page, {
      title: '查看结果？',
      buttonIndex: 1,
      buttonLabel: '查看',
      command: null,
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

  /**
   * Viewing phase, first view of the revealed card: 知道了 submits `fibking.role.viewed` and the
   * card closes once the server has recorded it.
   */
  async confirmIdentityView(): Promise<CommitReceipt> {
    const modal = this.page.getByTestId(TESTIDS.fibIdentityModal);
    const confirmButton = modal.getByTestId(TESTIDS.roleCardConfirmButton);
    await expect(confirmButton).toHaveText('知道了');
    await expect(confirmButton).not.toHaveAttribute('aria-disabled', 'true');
    const receipt = await awaitCommit(this.page, isRoleViewed, confirmButton);
    await expect(modal, receipt.uiMessage('the identity card closed')).not.toBeVisible();
    return receipt;
  }

  async revealRound(): Promise<CommitReceipt> {
    const receipt = await this.submitRoomAction(
      TESTIDS.fibRevealRoundButton,
      '公布答案？',
      'fibking.round.reveal',
    );
    await this.expectMenuClosed();
    // The result is the ended round's identity card: a cell of the lookup bar.
    await this.expectRoomAction(TESTIDS.fibViewResultButton, '查看结果');
    return receipt;
  }

  /** 重新抽词 deals again (`fibking.roles.assign`, useFibRoomState redrawRound). */
  async redrawRound(): Promise<void> {
    const receipt = await this.submitRoomAction(
      TESTIDS.fibRedrawRoundButton,
      '重新抽词？',
      'fibking.roles.assign',
    );
    await expect(
      this.page.getByTestId(TESTIDS.fibPreparationStatus),
      receipt.uiMessage('the preparation status shown'),
    ).toBeVisible();
    await this.expectMenuClosed();
    await this.expectPreparedForViewing(receipt);
  }

  async restartGame(): Promise<CommitReceipt> {
    await this.clickRoomAction(TESTIDS.restartButton);
    const receipt = await pressPromptButton(this.page, {
      title: '重新开始？',
      buttonIndex: 1,
      buttonLabel: '重新开始',
      command: isGameRestart,
    });
    if (receipt === null) throw new Error('[FAIL-FAST] the restart declared a command');
    await this.expectRoomAction(TESTIDS.assignRolesButton, '分配角色');
    return receipt;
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
