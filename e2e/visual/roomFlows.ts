import { type Page } from '@playwright/test';

import { type RoomFixture } from '../../packages/web/preview/room-fixtures';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { pressPromptButton } from '../helpers/prompts';
import { waitForPageChange } from '../helpers/waits';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import { expectPage } from './capture';
import { enterFixtureRoom } from './roomScene';

type SessionGameType =
  | 'avalon'
  | 'decrypto'
  | 'drawbluff'
  | 'drawguess'
  | 'fibking'
  | 'pictionary'
  | 'secrethitler'
  | 'spotmatch'
  | 'storyrelay'
  | 'undercover';

/** Create a session-game room with its default config, as its host, through the real flow. */
export async function enterSessionRoom(page: Page, gameType: SessionGameType): Promise<RoomPage> {
  await new HomePage(page).clickCreateRoom(gameType);
  const submit = page.getByTestId(TESTIDS.gameConfigSubmit(gameType));
  await expect(submit).toBeVisible();
  await waitForPageChange(page);
  await submit.click();
  const room = new RoomPage(page);
  await room.waitForReady('created');
  // The submit tap leaves the pointer over the room's hand; park it so no card shows its hover lift.
  await page.mouse.move(0, 0);
  return room;
}

/** Open the engine-built twelve-seat werewolf scene. */
export async function enterWerewolfFixtureRoom(page: Page, fixture: RoomFixture): Promise<void> {
  await enterFixtureRoom(page, 'werewolf', fixture);
  await new RoomPage(page).expectSeatCount(12);
}

/** A werewolf room entered mid-night, past the tap that resumes its audio (已返回房间). */
export async function enterWerewolfNightFixtureRoom(
  page: Page,
  fixture: RoomFixture,
): Promise<void> {
  await enterWerewolfFixtureRoom(page, fixture);
  const resume = page.getByTestId(TESTIDS.alertModal);
  await expect(resume.getByTestId(TESTIDS.alertTitle)).toHaveText('已返回房间');
  await resume.getByTestId(TESTIDS.alertButton(0)).click();
  await expect(resume).toBeHidden();
}

type RevealQuestion = '查看身份？' | '查看词卡？';

/**
 * Taps 查看身份 (or 查看词卡) and its question's 查看: the reveal dialog opens and its entrance
 * starts.
 */
export async function startIdentityReveal(
  page: Page,
  question: RevealQuestion,
  dialogTestId: string,
): Promise<void> {
  await (await new RoomPage(page).viewIdentityButton()).click();
  // 查看 only opens the reveal (RoomPage.reopenRole precedent); its 知道了 is the submit key.
  await pressPromptButton(page, {
    title: question,
    buttonIndex: 1,
    buttonLabel: '查看',
    command: null,
  });
  await expect(page.getByTestId(dialogTestId)).toBeVisible();
}

/**
 * Opens the host's own identity reveal through 查看身份 and its question, and waits for its dwell
 * frame: 知道了 unlocks once the entrance has played (under reduced motion, the 200ms fade; at full
 * motion, the whole sequence; a first view also waits for its line art to decode).
 */
export async function openIdentityReveal(
  page: Page,
  question: RevealQuestion,
  dialogTestId: string,
  { unlockTimeout }: { readonly unlockTimeout?: number } = {},
): Promise<void> {
  await startIdentityReveal(page, question, dialogTestId);
  const confirm = page.getByTestId(TESTIDS.roleCardConfirmButton);
  await expect(confirm).toHaveText('知道了');
  await expect(confirm).not.toHaveAttribute('aria-disabled', 'true', { timeout: unlockTimeout });
  // The question's 查看 tap leaves the pointer over the reveal; park it so 知道了 shows no hover.
  await page.mouse.move(0, 0);
}

/**
 * The room menu (docs/room-action-zone-design.md §4.2), opened over every game's room as its host
 * (the page user is the projected viewer), plus the fibking spectator and
 * a seated player in a real werewolf lobby.
 * Every viewer and row state the menu draws (a player, a spectator, a locked row with its reason,
 * a row in flight, a pressed tile, the shared danger keys, a host sub-group) is pinned on the UI
 * gallery's room-menu page (`/__bench/ui/room-menu?menu=<id>`) below, which opens one of the menus
 * `galleryRoomMenus.ts` builds from the shared builders in the room's own menu sheet; a game's own
 * danger key is shot in its real room (the party tool's 结束身份 below).
 */
export async function expectRoomMenu(page: Page, name: string): Promise<void> {
  await expect(page.getByTestId(TESTIDS.assistantBubble)).toBeVisible();
  await new RoomPage(page).openMenu();
  await expect(page.getByTestId(TESTIDS.assistantMenu)).toHaveText('小助手');
  await page.mouse.move(0, 0);
  await expectMenuSheet(page, `room-menu-${name}`, { avatars: true });
}

/**
 * Shoots the open room-menu sheet with the page. The page shot shows the sheet as it opens: every
 * menu fits its sheet at the widths shot, so the shot shows all of it. A menu that outgrows its
 * sheet fails here, to be shot scrolled too.
 */
export async function expectMenuSheet(
  page: Page,
  name: string,
  { avatars = false } = {},
): Promise<void> {
  const body = page.getByTestId(TESTIDS.roomMenuSheetBody);
  const overflows = await body.evaluate((element) => element.scrollHeight > element.clientHeight);
  expect(overflows, `room menu ${name} fits its sheet`).toBe(false);
  await expectPage(page, name, { avatars });
}
