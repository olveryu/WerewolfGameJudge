import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  enterRoomCodeViaNumPad,
  extractRoomCode,
  openJoinRoomDialog,
  submitJoinRoom,
} from '../helpers/home';
import { confirmPrompt, pressPromptButton } from '../helpers/prompts';
import { waitForRoomScreenReady } from '../helpers/waits';

/** How long a seat change takes to reach every client. */
const SEAT_BROADCAST_TIMEOUT_MS = 10_000;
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

  async waitForReady(role: 'host' | 'joiner' = 'host') {
    await waitForRoomScreenReady(this.page, { role });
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
    await waitForRoomScreenReady(this.page, { role: 'joiner' });
  }

  /** Assert the seat grid renders exactly `count` seats (seat numbers are contiguous from 0). */
  async expectSeatCount(count: number): Promise<void> {
    await expect(this.getSeatTile(count - 1)).toBeVisible();
    await expect(this.getSeatTile(count)).toHaveCount(0);
  }

  // ---------------------------------------------------------------------------
  // Seat Actions
  // ---------------------------------------------------------------------------

  /** Click a seat and confirm the "入座" dialog. Waits for green seat badge to confirm seat taken. */
  async seatAt(seat: number) {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.seatConfirmTitle)).toHaveText('入座', {
      timeout: 5000,
    });
    await this.page.getByTestId(TESTIDS.seatConfirmOk).click();
    // Wait for seat broadcast to arrive — green seat badge confirms the seat is taken
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).toBeVisible({
      timeout: 10_000,
    });
  }

  /** Move from the current seat and confirm the explicit "换座" intent. */
  async moveToSeat(seat: number) {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.seatConfirmTitle)).toHaveText('换座', {
      timeout: 5000,
    });
    await this.page.getByTestId(TESTIDS.seatConfirmOk).click();
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).toBeVisible({
      timeout: 10_000,
    });
  }

  /** Click own seat and leave directly from the profile. */
  async standUp(seat: number) {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).toBeVisible({ timeout: 5000 });
    const leaveSeat = this.page.getByTestId(TESTIDS.playerProfileLeaveSeatButton);
    await expect(leaveSeat).toHaveText('离座');
    await leaveSeat.click();
    // The card holds until the leave lands, then closes.
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).not.toBeVisible({
      timeout: 10_000,
    });
    await expect(this.page.getByTestId(TESTIDS.seatConfirmModal)).not.toBeVisible();
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).not.toBeVisible({
      timeout: 10_000,
    });
  }

  /**
   * Host kicks a player from their seat.
   * Taps the occupied seat → profile card opens → clicks "移出座位" → directly kicks (no confirm
   * dialog); the card stays, its key busy, until the kick lands.
   */
  async kickPlayer(seat: number) {
    await this.getSeatTile(seat).click();
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).toBeVisible({ timeout: 5000 });
    // "移出座位" inside the profile card kicks directly
    const kick = this.page.getByTestId(TESTIDS.playerProfileKickButton);
    await expect(kick).toHaveText('移出座位');
    await kick.click();
    // The card holds until the kick lands, then closes.
    await expect(this.page.getByTestId(TESTIDS.playerProfileCard)).not.toBeVisible({
      timeout: 10_000,
    });
    await expect(this.page.getByTestId(TESTIDS.seatConfirmModal)).not.toBeVisible();
    await this.expectSeatEmpty(seat);
  }

  /** Check if green seat badge (my seat) is visible anywhere. */
  async expectMyBadgeVisible() {
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).toBeVisible({ timeout: 3000 });
  }

  async expectNotSeated(): Promise<void> {
    await expect(this.page.getByTestId(TESTIDS.mySeatBadge)).not.toBeVisible({
      timeout: 10_000,
    });
  }

  /** Assert the 0-based seat holds a player, waiting for the broadcast to arrive. */
  async expectSeatOccupied(seat: number): Promise<void> {
    await expect(this.getSeatTile(seat)).toHaveAttribute('data-empty', 'false', {
      timeout: SEAT_BROADCAST_TIMEOUT_MS,
    });
  }

  /** Assert the 0-based seat is empty, waiting for the broadcast to arrive. */
  async expectSeatEmpty(seat: number): Promise<void> {
    await expect(this.getSeatTile(seat)).toHaveAttribute('data-empty', 'true', {
      timeout: SEAT_BROADCAST_TIMEOUT_MS,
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
    await expect(entry).toBeVisible({ timeout: 15_000 });
    await entry.click();
    await expect(this.menu).toBeVisible();
    return this.menu;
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
   */
  async roomAction(actionTestID: string, timeoutMs = 15_000): Promise<Locator> {
    const inZone = this.actionZone.getByTestId(actionTestID);
    const inMenu = this.menu.getByTestId(actionTestID);
    await expect(async () => {
      if (await inZone.isVisible()) return;
      await this.openMenu();
      if (await inMenu.isVisible()) return;
      await this.closeMenu();
      throw new Error(`Room action "${actionTestID}" is neither in the action zone nor the menu`);
    }).toPass({ timeout: timeoutMs });
    return (await inZone.isVisible()) ? inZone : inMenu;
  }

  /** Assert a room action's label, wherever it stands, and leave the menu closed. */
  async expectRoomAction(actionTestID: string, label: string, timeoutMs = 15_000): Promise<void> {
    const action = await this.roomAction(actionTestID, timeoutMs);
    await expect(action).toHaveAccessibleName(label, { timeout: timeoutMs });
    await this.closeMenu();
  }

  /** Assert an action stands in the action zone, where the viewer is asked to take it. */
  async expectZoneAction(actionTestID: string, label: string, timeoutMs = 15_000): Promise<void> {
    const action = this.actionZone.getByTestId(actionTestID);
    await expect(action).toBeVisible({ timeout: timeoutMs });
    await expect(action).toHaveAccessibleName(label, { timeout: timeoutMs });
  }

  /**
   * Assert the action zone asks for a seat directly: its hint names the action, and no key has to
   * be pressed before a seat is tapped.
   */
  async expectSeatPickHint(hint: string, timeoutMs = 30_000): Promise<void> {
    await expect(this.actionZone).toContainText(hint, { timeout: timeoutMs });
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

  /** Confirm the question a room action asks: wait for its title, then press its confirm key. */
  async confirmRoomAction(title: string): Promise<void> {
    await confirmPrompt(this.page, title);
  }

  /** Press a room action that asks for confirmation, and confirm it. */
  async clickRoomActionAndConfirm(actionTestID: string, title: string): Promise<void> {
    await this.clickRoomAction(actionTestID);
    await this.confirmRoomAction(title);
  }

  // ---------------------------------------------------------------------------
  // Game Flow
  // ---------------------------------------------------------------------------

  /** Click "分配角色" and confirm the dialog. Wait for role assignment to propagate. */
  async prepareRoles() {
    await this.clickRoomActionAndConfirm(TESTIDS.assignRolesButton, '分配角色？');
    await this.expectZoneAction(TESTIDS.roomViewIdentityButton, '查看身份');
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
    await expect(viewButton).toHaveAccessibleName('查看身份', { timeout: 15_000 });
    await viewButton.click();
    await pressPromptButton(this.page, {
      title: '查看身份？',
      buttonIndex: 1,
      buttonLabel: '查看',
    });
    const modal = this.page.getByTestId(TESTIDS.roleCardModal);
    // The first view plays the reveal entrance before 知道了 unlocks (closeRoleCard waits for it).
    await expect(modal).toBeVisible({ timeout: 15_000 });
    return modal;
  }

  /** Close the open role card through its 知道了 button, once its entrance has unlocked it. */
  async closeRoleCard(): Promise<void> {
    const confirm = this.page.getByTestId(TESTIDS.roleCardConfirmButton);
    await expect(confirm).toHaveText('知道了');
    await expect(confirm).not.toHaveAttribute('aria-disabled', 'true');
    // The card may overflow a short viewport; a DOM click skips the viewport check.
    await confirm.evaluate((element: HTMLElement) => element.click());
    await expect(this.page.getByTestId(TESTIDS.roleCardModal)).toBeHidden();
  }

  /** View the own role card and close it. */
  async viewRole(): Promise<void> {
    await this.openRoleCard();
    await this.closeRoleCard();
  }

  /** View the own role card, returning the role's display name (e.g. "狼人", "预言家"). */
  async viewRoleAndCapture(): Promise<string> {
    const modal = await this.openRoleCard();
    const displayName = await modal.getByTestId(TESTIDS.roleCardName).innerText();
    await this.closeRoleCard();
    return displayName;
  }

  /** Click "开始游戏" and confirm dialog. */
  async startGame() {
    // All players must complete viewRole before this button appears —
    // server-authoritative broadcast propagation can take several seconds.
    const header = this.page.getByTestId(TESTIDS.roomHeader);
    const previousPhase = await header.getAttribute('data-phase');
    if (previousPhase === null) throw new Error('Room header has no current phase');
    await this.clickRoomActionAndConfirm(TESTIDS.startGameButton, '开始游戏？');
    await expect(header).not.toHaveAttribute('data-phase', previousPhase, { timeout: 15_000 });
  }

  /** Confirm restart and wait for the role-assignment action. */
  async returnToLobby() {
    await this.clickRoomAction(TESTIDS.restartButton);
    await pressPromptButton(this.page, {
      title: '重新开始？',
      buttonIndex: 1,
      buttonLabel: '重新开始',
    });
    // Wait for restart broadcast — the host task returns to role assignment.
    await this.expectZoneAction(TESTIDS.assignRolesButton, '分配角色');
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
