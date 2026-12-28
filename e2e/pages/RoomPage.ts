import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

import type { RoomArrangement } from '../../packages/web/src/features/room/hooks/useRoomLayout';
import { TESTIDS } from '../../packages/web/src/testids';
import { BROADCAST_SETTLE_MS, UI_SETTLE_MS } from '../helpers/budgets';
import {
  awaitCommit,
  type CommandMatcher,
  type CommitReceipt,
  isGameBegin,
  isGameRestart,
  isRolesAssign,
  isRoleViewed,
} from '../helpers/command-frames';
import {
  enterRoomCodeViaNumPad,
  extractRoomCode,
  openJoinRoomDialog,
  submitJoinRoom,
} from '../helpers/home';
import { confirmPrompt, pressPromptButton } from '../helpers/prompts';
import { waitForRoomScreenReady } from '../helpers/waits';

/**
 * RoomPage Page Object
 *
 * Encapsulates all Room Screen interactions:
 * - Seat management (sit / stand / switch)
 * - Room status
 * - Game flow triggers (prepare roles, view role, start game, restart)
 */
export class RoomPage {
  constructor(protected readonly page: Page) {}

  // ---------------------------------------------------------------------------
  // Selectors
  // ---------------------------------------------------------------------------

  /** Precise locator for a seat tile by 0-based seat number. */
  getSeatTile(seat: number) {
    return this.page.getByTestId(TESTIDS.seatTilePressable(seat));
  }

  // ---------------------------------------------------------------------------
  // Waits
  // ---------------------------------------------------------------------------

  /** A room guide fills the scrolling column even when its contents cannot size it. */
  async expectGuideFits(gameType: GameType): Promise<void> {
    const guide = this.page.getByTestId(TESTIDS.gameGuideScreenRoot(gameType));
    const heading = guide.getByTestId(TESTIDS.gameGuideHeading);
    await expect(guide).toBeVisible();
    await expect(heading).toBeVisible();
    const { available, width, overflow } = await guide.evaluate((root) => {
      const column = root.parentElement;
      if (!column) throw new Error('Room guide has no containing column');
      const style = getComputedStyle(column);
      return {
        available:
          column.clientWidth -
          parseFloat(style.paddingInlineStart) -
          parseFloat(style.paddingInlineEnd),
        width: root.clientWidth,
        overflow: column.scrollWidth - column.clientWidth,
      };
    });
    // clientWidth excludes scrollbars and rounds to CSS pixels, unlike computed padding.
    expect(available).toBeGreaterThan(0);
    expect(Math.abs(width - available), `${gameType} guide vs. column`).toBeLessThanOrEqual(1);
    expect(overflow, `${gameType} horizontal overflow`).toBeLessThanOrEqual(1);
    const headingWidth = await heading.evaluate((element) => element.clientWidth);
    expect(Math.abs(headingWidth - width), `${gameType} heading vs. guide`).toBeLessThanOrEqual(1);
  }

  /**
   * The arrangement rendered for this window, read from the DOM (`data-arrangement`;
   * useRoomLayout.ts decides it): specs branch on what the app chose, never on their own copy
   * of the rule. The room content carries it for a seats room; a stage room's content stays a
   * column and its canvas task frame (`RoomTaskFrame`, `body="canvas"`) carries its own, so pass
   * that frame for a drawing step.
   */
  async arrangement(
    of: Locator = this.page.getByTestId(TESTIDS.roomContent),
  ): Promise<RoomArrangement> {
    const value = await of.getAttribute('data-arrangement');
    if (value !== 'column' && value !== 'split') {
      throw new Error(`[FAIL-FAST] no known data-arrangement: ${String(value)}`);
    }
    return value;
  }

  async waitForReady(entry: 'created' | 'other') {
    await waitForRoomScreenReady(this.page, { entry });
  }

  // ---------------------------------------------------------------------------
  // Room Info
  // ---------------------------------------------------------------------------

  async getRoomCode(): Promise<string> {
    return extractRoomCode(this.page);
  }

  /** Join a room from the home screen by entering the room code on the numpad. */
  async joinViaCode(roomCode: string): Promise<void> {
    await openJoinRoomDialog(this.page);
    await enterRoomCodeViaNumPad(this.page, roomCode);
    await submitJoinRoom(this.page);
    await waitForRoomScreenReady(this.page, { entry: 'other' });
  }

  /** Assert the seat grid renders exactly `count` seats (seat numbers are contiguous from 0). */
  async expectSeatCount(count: number): Promise<void> {
    await expect(this.getSeatTile(count - 1)).toBeVisible();
    await expect(this.getSeatTile(count)).toHaveCount(0);
  }

  // ---------------------------------------------------------------------------
  // Seat Actions
  // ---------------------------------------------------------------------------

  /** Click a seat, confirm 入座 (`room.seat.take`), and see the own-seat badge. */
  async seatAt(seat: number): Promise<CommitReceipt> {
    return this.takeSeat(seat, '入座');
  }

  /** Move from the current seat and confirm the explicit 换座 intent (`room.seat.take`). */
  async moveToSeat(seat: number): Promise<CommitReceipt> {
    return this.takeSeat(seat, '换座');
  }

  private async takeSeat(seat: number, intent: '入座' | '换座'): Promise<CommitReceipt> {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.seatConfirmTitle)).toHaveText(intent);
    const receipt = await awaitCommit(
      this.page,
      'room.seat.take',
      this.page.getByTestId(TESTIDS.seatConfirmOk),
    );
    await expect(
      this.page.getByTestId(TESTIDS.mySeatBadge),
      receipt.uiMessage('the own-seat badge shown'),
    ).toBeVisible();
    return receipt;
  }

  /** Click own seat and leave directly from the profile (`room.seat.leave`). */
  async standUp(seat: number): Promise<CommitReceipt> {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).toBeVisible();
    const leaveSeat = this.page.getByTestId(TESTIDS.playerProfileLeaveSeatButton);
    await expect(leaveSeat).toHaveText('离座');
    const receipt = await awaitCommit(this.page, 'room.seat.leave', leaveSeat);
    // The card holds until the leave lands, then closes.
    await expect(
      this.page.getByTestId(TESTIDS.playerProfileCard),
      receipt.uiMessage('the profile card closed'),
    ).not.toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.seatConfirmModal)).not.toBeVisible();
    await expect(
      this.page.getByTestId(TESTIDS.mySeatBadge),
      receipt.uiMessage('the own-seat badge gone'),
    ).not.toBeVisible();
    return receipt;
  }

  /**
   * Host kicks a player from their seat.
   * Taps the occupied seat → profile card opens → clicks "移出座位" → confirms「将N号移出座位？」;
   * the card stays, its key busy, until the kick lands.
   */
  async kickPlayer(seat: number): Promise<CommitReceipt> {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).toBeVisible();
    const kick = this.page.getByTestId(TESTIDS.playerProfileKickButton);
    await expect(kick).toHaveText('移出座位');
    await kick.click();
    const receipt = await confirmPrompt(this.page, `将${seat + 1}号移出座位？`, 'room.seat.kick');
    // The card holds until the kick lands, then closes.
    await expect(
      this.page.getByTestId(TESTIDS.playerProfileCard),
      receipt.uiMessage('the profile card closed'),
    ).not.toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.seatConfirmModal)).not.toBeVisible();
    await expect(this.getSeatTile(seat), receipt.uiMessage('the seat empty')).toHaveAttribute(
      'data-empty',
      'true',
    );
    return receipt;
  }

  /** Assert the own-seat badge is shown; the caller has reached the seat change's sync point. */
  async expectMyBadgeVisible() {
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).toBeVisible();
  }

  /** Assert the own-seat badge is gone; the caller has reached the seat change's sync point. */
  async expectNotSeated(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).not.toBeVisible();
  }

  /**
   * Assert the 0-based seat holds a player as broadcast by the server: the caller has the
   * receipt of the page that took it.
   */
  async expectSeatOccupied(seat: number): Promise<void> {
    await expect(this.getSeatTile(seat)).toHaveAttribute('data-empty', 'false', {
      timeout: BROADCAST_SETTLE_MS,
    });
  }

  /**
   * Assert the 0-based seat is empty as broadcast by the server: the caller has the receipt of
   * the page that left or cleared it.
   */
  async expectSeatEmpty(seat: number): Promise<void> {
    await expect(this.getSeatTile(seat)).toHaveAttribute('data-empty', 'true', {
      timeout: BROADCAST_SETTLE_MS,
    });
  }

  // ---------------------------------------------------------------------------
  // Room actions: the action zone and the header menu
  // ---------------------------------------------------------------------------

  /** The action zone at the bottom of the room: what the viewer has to do right now. */
  get actionZone(): Locator {
    return this.page.getByTestId(TESTIDS.roomActionZone);
  }

  /** The header menu's sheet. */
  get menu(): Locator {
    return this.page.getByTestId(TESTIDS.roomMenuSheet);
  }

  /** Open the header menu (a no-op when it is open) and return its sheet. */
  async openMenu(): Promise<Locator> {
    if (await this.menu.isVisible()) return this.menu;
    const entry = this.page.getByTestId(TESTIDS.roomMenuButton);
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(this.menu).toBeVisible();
    return this.menu;
  }

  /** Choose another eligible bot directly, or return to the real viewer. */
  async controlBot(seat: number | null): Promise<void> {
    const menu = await this.openMenu();
    await menu.getByTestId(TESTIDS.roomBotEntry).click();
    const picker = this.page.getByTestId(TESTIDS.roomBotPicker);
    await picker
      .getByTestId(
        seat === null ? TESTIDS.controlledSeatReleaseButton : TESTIDS.roomBotSelect(seat),
      )
      .click();
    await expect(picker).toBeHidden();
    await this.expectMenuClosed();
    const entry = this.page.getByTestId(TESTIDS.roomMenuButton);
    const mark = entry.getByTestId(TESTIDS.roomBotMark);
    if (seat !== null) {
      await expect(mark).toHaveText(String(seat + 1));
      return;
    }
    await expect(async () => {
      expect(await entry.isVisible()).toBe(true);
      const label = await entry.getAttribute('aria-label');
      if (label === '菜单') {
        expect(await mark.count()).toBe(0);
      } else {
        expect(label).toBe('菜单，有机器人等待接管');
        expect(await mark.allTextContents()).toEqual(['!']);
        expect(await mark.isVisible()).toBe(true);
      }
    }).toPass({ timeout: UI_SETTLE_MS });
  }

  /** Close the header menu without choosing a row. */
  async closeMenu(): Promise<void> {
    if (!(await this.menu.isVisible())) return;
    await this.page.keyboard.press('Escape');
    await this.expectMenuClosed();
  }

  /** Assert the menu is closed: a pressed row closes it before it acts. */
  async expectMenuClosed(): Promise<void> {
    await expect(this.menu).toBeHidden();
  }

  /**
   * Bring a room action's control on screen and return it. An action the viewer has to take
   * stands in the action zone; every other one is a row of the header menu, which this opens.
   * The caller presses or inspects the control, and closes the menu when it only inspected.
   *
   * @param budgetMs `UI_SETTLE_MS` after the page's own receipt; `BROADCAST_SETTLE_MS` (plus any
   *   domain constant) after another page's receipt or a server-driven advance
   */
  async roomAction(actionTestID: string, budgetMs = UI_SETTLE_MS): Promise<Locator> {
    const inZone = this.actionZone.getByTestId(actionTestID);
    const inMenu = this.menu.getByTestId(actionTestID);
    await expect(async () => {
      if (await inZone.isVisible()) return;
      await this.openMenu();
      if (await inMenu.isVisible()) return;
      await this.closeMenu();
      throw new Error(`Room action "${actionTestID}" is neither in the action zone nor the menu`);
    }).toPass({ timeout: budgetMs });
    return (await inZone.isVisible()) ? inZone : inMenu;
  }

  /** Assert a room action's label, wherever it stands, and leave the menu closed. */
  async expectRoomAction(
    actionTestID: string,
    label: string,
    budgetMs = UI_SETTLE_MS,
  ): Promise<void> {
    const action = await this.roomAction(actionTestID, budgetMs);
    await expect(action).toHaveAccessibleName(label);
    await this.closeMenu();
  }

  /** Assert an action stands in the action zone, where the viewer is asked to take it. */
  async expectZoneAction(
    actionTestID: string,
    label: string,
    budgetMs = UI_SETTLE_MS,
  ): Promise<void> {
    const action = this.actionZone.getByTestId(actionTestID);
    await expect(action).toBeVisible({ timeout: budgetMs });
    await expect(action).toHaveAccessibleName(label);
  }

  /**
   * Assert the action zone asks for a seat directly: its hint names the action, and no key has to
   * be pressed before a seat is tapped.
   */
  async expectSeatPickHint(hint: string, budgetMs = UI_SETTLE_MS): Promise<void> {
    await expect(this.actionZone).toContainText(hint, { timeout: budgetMs });
  }

  /** Assert the host's current task is blocked in the action zone, with its reason. */
  async expectHostTaskBlockedReason(actionTestID: string, reason: string | RegExp): Promise<void> {
    const action = this.actionZone.getByTestId(actionTestID);
    await expect(action).toHaveAttribute('aria-disabled', 'true');
    await expect(action).toHaveAccessibleDescription(reason);
  }

  /** Assert a room action is in neither the action zone nor the menu. */
  async expectRoomActionAbsent(actionTestID: string): Promise<void> {
    await expect(this.actionZone.getByTestId(actionTestID)).toHaveCount(0);
    if (await this.page.getByTestId(TESTIDS.roomMenuButton).isVisible()) {
      const menu = await this.openMenu();
      await expect(menu.getByTestId(actionTestID)).toHaveCount(0);
      await this.closeMenu();
    }
  }

  /** Press a room action, wherever it stands. */
  async clickRoomAction(actionTestID: string): Promise<void> {
    const action = await this.roomAction(actionTestID);
    await action.click();
  }

  /**
   * Confirm the question a room action asks: wait for its title, press its confirm key and await
   * the declared command's receipt (null: the confirm key sends nothing).
   */
  async confirmRoomAction(title: string, command: CommandMatcher): Promise<CommitReceipt>;
  async confirmRoomAction(title: string, command: null): Promise<null>;
  async confirmRoomAction(
    title: string,
    command: CommandMatcher | null,
  ): Promise<CommitReceipt | null>;
  async confirmRoomAction(
    title: string,
    command: CommandMatcher | null,
  ): Promise<CommitReceipt | null> {
    return confirmPrompt(this.page, title, command);
  }

  /** Press a room action that asks for confirmation, and confirm it. */
  async clickRoomActionAndConfirm(
    actionTestID: string,
    title: string,
    command: CommandMatcher,
  ): Promise<CommitReceipt>;
  async clickRoomActionAndConfirm(
    actionTestID: string,
    title: string,
    command: null,
  ): Promise<null>;
  async clickRoomActionAndConfirm(
    actionTestID: string,
    title: string,
    command: CommandMatcher | null,
  ): Promise<CommitReceipt | null> {
    await this.clickRoomAction(actionTestID);
    return this.confirmRoomAction(title, command);
  }

  // ---------------------------------------------------------------------------
  // Game Flow
  // ---------------------------------------------------------------------------

  /** Click "分配角色" and confirm the dialog. Wait for role assignment to propagate. */
  async prepareRoles(): Promise<CommitReceipt> {
    const receipt = await this.clickRoomActionAndConfirm(
      TESTIDS.assignRolesButton,
      '分配角色？',
      isRolesAssign,
    );
    const view = this.actionZone.getByTestId(TESTIDS.roomViewIdentityButton);
    await expect(view, receipt.uiMessage('the 查看身份 key shown')).toBeVisible();
    await expect(view).toHaveAccessibleName('查看身份');
    return receipt;
  }

  /**
   * Bring the identity action on screen: a key of the action zone until the viewer has seen
   * the card, the menu's first row afterwards.
   */
  async viewIdentityButton(): Promise<Locator> {
    return this.roomAction(TESTIDS.roomViewIdentityButton);
  }

  /** Open the own role card through 查看身份 and return the dialog. */
  async openRoleCard(): Promise<Locator> {
    const viewButton = await this.viewIdentityButton();
    await expect(viewButton).toHaveAccessibleName('查看身份');
    await viewButton.click();
    await pressPromptButton(this.page, {
      title: '查看身份？',
      buttonIndex: 1,
      buttonLabel: '查看',
      command: null,
    });
    const modal = this.page.getByTestId(TESTIDS.roleCardModal);
    await expect(modal).toBeVisible();
    return modal;
  }

  /** The open role card's 知道了, once the reveal entrance has unlocked it. */
  private async readyRoleConfirm(): Promise<Locator> {
    const confirm = this.page.getByTestId(TESTIDS.roleCardConfirmButton);
    await expect(confirm).toHaveText('知道了');
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    return confirm;
  }

  /**
   * First view: 知道了 is the submit key of `<game>.role.viewed`; the card closes once the
   * server has recorded the view. The press is a DOM click (awaitCommit), which also reaches a
   * card that overflows a short viewport.
   */
  async acknowledgeRole(): Promise<CommitReceipt> {
    const receipt = await awaitCommit(this.page, isRoleViewed, await this.readyRoleConfirm());
    await expect(
      this.page.getByTestId(TESTIDS.roleCardModal),
      receipt.uiMessage('the role card closed'),
    ).toBeHidden();
    return receipt;
  }

  /** Re-open: 知道了 is a local key that sends nothing. */
  async reopenRole(): Promise<void> {
    const confirm = await this.readyRoleConfirm();
    // The card may overflow a short viewport; a DOM click skips the viewport check.
    await confirm.evaluate((element: HTMLElement) => element.click());
    await expect(this.page.getByTestId(TESTIDS.roleCardModal)).toBeHidden();
  }

  /** First view of the own role card: open it and acknowledge it. */
  async viewRole(): Promise<CommitReceipt> {
    await this.openRoleCard();
    return this.acknowledgeRole();
  }

  /**
   * First view of the own role card, returning the role's display name (e.g. "狼人", "预言家").
   */
  async viewRoleAndCapture(): Promise<string> {
    const modal = await this.openRoleCard();
    const displayName = await modal.getByTestId(TESTIDS.roleCardName).innerText();
    await this.acknowledgeRole();
    return displayName;
  }

  /** Click 开始游戏, confirm it, and see the phase move on. */
  async startGame(): Promise<CommitReceipt> {
    const header = this.page.getByTestId(TESTIDS.roomHeader);
    const previousPhase = await header.getAttribute('data-phase');
    if (previousPhase === null) throw new Error('Room header has no current phase');
    const receipt = await this.clickRoomActionAndConfirm(
      TESTIDS.startGameButton,
      '开始游戏？',
      isGameBegin,
    );
    await expect(header, receipt.uiMessage('the phase moved on')).not.toHaveAttribute(
      'data-phase',
      previousPhase,
    );
    return receipt;
  }

  /** Confirm 重新开始 (`<game>.game.restart`) and see the role-assignment action return. */
  async returnToLobby(): Promise<CommitReceipt> {
    const receipt = await this.restart();
    const assign = this.actionZone.getByTestId(TESTIDS.assignRolesButton);
    await expect(assign, receipt.uiMessage('the 分配角色 key back')).toBeVisible();
    await expect(assign).toHaveAccessibleName('分配角色');
    return receipt;
  }

  /** Confirm 重新开始 (`<game>.game.restart`); the caller asserts the game's lobby. */
  async restart(): Promise<CommitReceipt> {
    await this.clickRoomAction(TESTIDS.restartButton);
    const receipt = await pressPromptButton(this.page, {
      title: '重新开始？',
      buttonIndex: 1,
      buttonLabel: '重新开始',
      command: isGameRestart,
    });
    return receipt;
  }

  /**
   * The header shows `phase` (`RoomShell` renders the adapter's phase as `data-phase`). `after`
   * is this page's receipt, or a named budget from `budgets.ts` when the phase follows another
   * page's command or a server-timed advance.
   */
  async expectPhase(phase: string, after: CommitReceipt | number): Promise<void> {
    const header = this.page.getByTestId(TESTIDS.roomHeader);
    if (typeof after === 'number') {
      await expect(header).toHaveAttribute('data-phase', phase, { timeout: after });
      return;
    }
    await expect(header, after.uiMessage(`the ${phase} phase`)).toHaveAttribute(
      'data-phase',
      phase,
    );
  }

  /** Click the settings button to open config in edit mode. */
  async openSettings() {
    await this.clickRoomAction(TESTIDS.roomSettingsButton);
  }

  /** Take a screenshot and attach to test info. */
  async screenshot(testInfo: TestInfo, name: string) {
    const screenshot = await this.page.screenshot();
    await testInfo.attach(name, { body: screenshot, contentType: 'image/png' });
  }
}
