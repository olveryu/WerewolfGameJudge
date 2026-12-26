import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { expect, type Page } from '@playwright/test';

import {
  LAST_HOME_HERO_KEY,
  LAST_SEEN_ANNOUNCEMENT_VERSION_KEY,
} from '../../packages/web/src/config/storageKeys';
import { APP_VERSION } from '../../packages/web/src/config/version';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { TESTIDS } from '../../packages/web/src/testids';
import { FIRST_LOAD_TIMEOUT_MS } from './budgets';
import { waitForPageChange } from './waits';

/**
 * Home Screen Helpers
 *
 * Entry into the app: Home readiness, anonymous login, game-mode selection and the
 * join-room dialog. Every element is located by its test id; visible copy is asserted
 * on the located element.
 */

/**
 * Record this version's announcement as already seen before every page load, so Home never
 * opens it on its own. Opened after auth settles, it would otherwise race the login dialog
 * that 进入房间 opens and take its focus, which dismisses that dialog.
 */
export async function suppressVersionAnnouncement(page: Page): Promise<void> {
  await page.addInitScript(
    ({ storageKey, version }) => {
      window.localStorage.setItem(storageKey, version);
    },
    {
      storageKey: prefixedStorageKey(LAST_SEEN_ANNOUNCEMENT_VERSION_KEY),
      version: APP_VERSION,
    },
  );
}

/** The first portrait of the production game catalog. */
export const PINNED_HOME_HERO = 'werewolf:villager';

/**
 * Make every page load draw the first Home picture, so screenshots of Home are stable. Before
 * each load forget the last picture, then pin only the synchronous secureRng draw immediately
 * following Home's read. All other reads and random requests keep their native behavior.
 */
export async function pinHomeHero(page: Page): Promise<void> {
  await page.addInitScript(
    ({ storageKey }) => {
      window.localStorage.removeItem(storageKey);
      // Every Storage read goes through unchanged (sessionStorage included: the router's scroll
      // restoration reads it); only Home's read of the key in localStorage arms the pin.
      // eslint-disable-next-line @typescript-eslint/unbound-method -- Forwarded below with its original receiver.
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (this: Storage, key: string) {
        const value = getItem.call(this, key);
        if (this === window.localStorage && key === storageKey) {
          const previous = Object.getOwnPropertyDescriptor(crypto, 'getRandomValues');
          const restore = () => {
            if (crypto.getRandomValues !== pickPortrait) return;
            if (previous) Object.defineProperty(crypto, 'getRandomValues', previous);
            else Reflect.deleteProperty(crypto, 'getRandomValues');
          };
          function pickPortrait<T extends Exclude<BufferSource, ArrayBuffer>>(array: T): T {
            restore();
            if (!(array instanceof Uint32Array) || array.length !== 1)
              return crypto.getRandomValues(array);
            array[0] = 0;
            return array;
          }
          Object.defineProperty(crypto, 'getRandomValues', {
            configurable: true,
            value: pickPortrait,
          });
          queueMicrotask(restore);
        }
        return value;
      };
    },
    { storageKey: prefixedStorageKey(LAST_HOME_HERO_KEY) },
  );
}

/** Verify Home consumed the pinned draw. */
export async function expectPinnedHomeHero(page: Page): Promise<void> {
  await expect(page.getByTestId(TESTIDS.homeHeroImage)).toHaveAttribute(
    'data-hero',
    PINNED_HOME_HERO,
  );
}

/** Wait for Home to render with its auth state settled (the entry buttons enable then). */
export async function waitForAppReady(page: Page): Promise<void> {
  await expect(page.getByTestId(TESTIDS.homeScreenRoot)).toBeVisible({
    timeout: FIRST_LOAD_TIMEOUT_MS,
  });
  await expect(page.getByTestId(TESTIDS.homeEnterRoomButton)).toBeEnabled({
    timeout: FIRST_LOAD_TIMEOUT_MS,
  });
}

/** Complete the explicit Home create-room mode selection. */
export async function startRoomCreation(page: Page, gameType: GameType): Promise<void> {
  await waitForPageChange(page);
  await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
  await selectGameMode(page, gameType);
}

/** The picker's entry boxes, in their on-screen order (gamePicker GAME_PICKER_TIERS). */
const GAME_PICKER_TIERS = ['main', 'mini'] as const;

/**
 * Select a catalog-backed game mode from the creation picker. A game's tier lives in the web
 * catalog's asset-importing home modules, which the e2e runner cannot load, so each tier's shelf
 * is opened in turn and read once its page is shown (the shelf renders with its page, so the read
 * is not a timing guess); a shelf without the game is left with Back.
 */
export async function selectGameMode(page: Page, gameType: GameType): Promise<void> {
  await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
  const option = page.getByTestId(TESTIDS.gameModePickerOption(gameType));
  for (const tier of GAME_PICKER_TIERS) {
    await waitForPageChange(page);
    await page.getByTestId(TESTIDS.gamePickerEntryBox(tier)).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage(tier))).toBeVisible();
    await waitForPageChange(page);
    if ((await option.count()) === 1) {
      await option.click();
      await page.getByTestId(TESTIDS.gamePickerSelect).click();
      return;
    }
    await page.goBack();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
  }
  throw new Error(`[FAIL-FAST] Game mode "${gameType}" is on no shelf of the picker`);
}

/**
 * Sign in anonymously from Home. A page whose session already restored returns at once.
 * Otherwise 进入房间 asks for a login; after the anonymous login the pending action opens
 * the join-room dialog, which is cancelled to leave Home idle.
 */
export async function ensureAnonLogin(page: Page): Promise<void> {
  await waitForAppReady(page);
  const userName = page.getByTestId(TESTIDS.homeUserName);
  if ((await userName.count()) > 0) return;

  await page.getByTestId(TESTIDS.homeEnterRoomButton).click();
  const loginDialog = page.getByTestId(TESTIDS.loginDialog);
  await expect(loginDialog).toHaveAccessibleName('登录');
  await page.getByTestId(TESTIDS.homeAnonLoginButton).click();
  // The anonymous login is an HTTP round trip (not a room command).
  await expect(userName).toBeVisible({ timeout: FIRST_LOAD_TIMEOUT_MS });

  const joinDialog = await openedJoinRoomDialog(page);
  await page.getByTestId(TESTIDS.joinRoomCancelButton).click();
  await expect(joinDialog).toBeHidden();
}

/**
 * Extract room number from room screen header.
 * Assumes we're on a room screen.
 */
export async function extractRoomCode(page: Page): Promise<string> {
  const headerLocator = page.getByTestId(TESTIDS.roomHeader);
  await expect(headerLocator).toBeVisible();
  const headerText = await headerLocator.textContent();
  // Match "房间 XXXX" pattern - room number follows "房间 " text
  const match = headerText?.match(/房间\s*(\d{4})/);
  if (!match) throw new Error(`Could not extract room number from: ${headerText}`);
  return match[1]!;
}

/** The join-room dialog, asserted open with its title. */
async function openedJoinRoomDialog(page: Page) {
  const dialog = page.getByTestId(TESTIDS.joinRoomDialog);
  await expect(dialog).toHaveAccessibleName('加入房间');
  return dialog;
}

/** Open the join-room dialog from Home (进入房间). */
export async function openJoinRoomDialog(page: Page): Promise<void> {
  const entry = page.getByTestId(TESTIDS.homeEnterRoomButton);
  await expect(entry).toContainText('进入房间');
  await entry.click();
  await openedJoinRoomDialog(page);
}

/**
 * Enter a room code using the NumPad component.
 * Call this after the join room dialog is visible.
 *
 * @param page - Playwright Page
 * @param roomCode - 4-digit room code string
 */
export async function enterRoomCodeViaNumPad(page: Page, roomCode: string): Promise<void> {
  await page.getByTestId(TESTIDS.numpadKey('clear')).click();
  for (const digit of roomCode) {
    await page.getByTestId(TESTIDS.numpadKey(digit)).click();
  }
}

/** Press 加入 in the join-room dialog. */
export async function submitJoinRoom(page: Page): Promise<void> {
  const submit = page.getByTestId(TESTIDS.joinRoomSubmitButton);
  await expect(submit).toHaveText('加入');
  await submit.click();
}
