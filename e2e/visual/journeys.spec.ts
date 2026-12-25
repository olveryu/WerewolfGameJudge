import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { FIRST_LOAD_TIMEOUT_MS } from '../helpers/budgets';
import {
  enterRoomCodeViaNumPad,
  expectPinnedHomeHero,
  openJoinRoomDialog,
  selectGameMode,
  startRoomCreation,
  submitJoinRoom,
  suppressVersionAnnouncement,
  waitForAppReady,
} from '../helpers/home';
import { gotoWithRetry } from '../helpers/ui';
import { waitForRoomScreenReady } from '../helpers/waits';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import { expectPageArtDecoded } from './avatarShapeProbe';
import {
  expectHeldKeysReadable,
  expectNoInlineOverflow,
  expectPage,
  expectPagePressed,
  focusFromKeyboard,
  holdPressed,
  movePointerOffSheet,
  pressKeysIn,
  pressKeysOf,
  test,
} from './capture';
import {
  ALL_REWARD_IDS,
  APPEARANCE_FRAMES_SCROLL_PX,
  bindVisualAccount,
  closeSelectSheet,
  expectSelectFitsEveryOption,
  expectSheetOpensOnPicked,
  fillToolboxIdentitiesToMax,
  LONGEST_TOOLBOX_IDENTITY_NAME,
  MATCH_TIME_ZONE,
  matchAt,
  matchSeat,
  openMatchHistory,
  openPersonalStats,
  openSelectSheet,
  openSettingsWithStatistics,
  openToolboxIdentitySetup,
  pickStatsGame,
  routeAvalonHistory,
  routeDecryptoHistory,
  routeMatchHistory,
  routeWerewolfHistory,
  scrollMatchTableToEnd,
  selectOptionCount,
  selectRowsOf,
  selectSheetOf,
  selectValueOf,
  TOOLBOX_IDENTITIES_ADDED,
} from './pageFlows';
import { enterSessionRoom } from './roomFlows';
import {
  expectGameBoxesStandOnShelves,
  expectGameBoxSizesMatchLayout,
  expectHeroOutranksHalves,
  expectScrolledBoxClearsHeader,
  setRootTextScale,
  shelfColumns,
} from './shelves';

/** Use the same portrait on both wrappers, including behind the translucent login dialog. */
async function openPackPreview(page: Page) {
  await page.addInitScript(() => {
    if (location.pathname === '/gacha') Math.random = () => 0.5;
  });
  await gotoWithRetry(page, '/gacha');
}

test.describe('Visual — signed-out entry', () => {
  test('home and login dialog', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await expectPinnedHomeHero(page);
    await expectPage(page, 'home-signed-out');
    await page.getByTestId(TESTIDS.homeEnterRoomButton).click();
    await expect(page.getByTestId(TESTIDS.loginDialog)).toHaveAccessibleName('登录');
    await expectPage(page, 'login-dialog', { avatars: true });
  });

  // The pin wraps `Storage.prototype.getItem`; every screen here runs under it, so it must
  // answer each storage from that storage (the router's scroll restoration reads sessionStorage).
  test('home picture pin leaves storage reads unchanged', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/');
    await waitForAppReady(page);
    await expectPinnedHomeHero(page);
    const reads = await page.evaluate(() => {
      const key = 'e2e-pin-probe';
      window.localStorage.setItem(key, 'local');
      window.sessionStorage.setItem(key, 'session');
      return {
        local: window.localStorage.getItem(key),
        session: window.sessionStorage.getItem(key),
      };
    });
    expect(reads).toEqual({ local: 'local', session: 'session' });
  });

  // The pack page's login: no 匿名登录, as an anonymous account still cannot open packs.
  test('pack page login dialog', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await openPackPreview(page);
    const loginButton = page.getByTestId(TESTIDS.gachaLoginButton);
    await expect(loginButton).toBeEnabled({ timeout: FIRST_LOAD_TIMEOUT_MS });
    await loginButton.click();
    await expect(page.getByTestId(TESTIDS.loginDialog)).toHaveAccessibleName('登录');
    await expect(page.getByTestId(TESTIDS.homeAnonLoginButton)).toHaveCount(0);
    await expectPage(page, 'login-dialog-gacha', { avatars: true });
  });

  test('admin first screen', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/admin');
    await expect(page.getByTestId(TESTIDS.adminLoginScreen)).toBeVisible();
    await expectPage(page, 'admin-login');
  });
});

test.describe('Visual — signed-in pages', () => {
  test('home, join dialog and settings', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await expectPage(page, 'home', { avatars: true });
    await openJoinRoomDialog(page);
    await expectPage(page, 'join-room-dialog', { avatars: true });
    await page.getByTestId(TESTIDS.joinRoomCancelButton).click();
    await expect(page.getByTestId(TESTIDS.joinRoomDialog)).toBeHidden();
    await new HomePage(page).clickSettings();
    await expect(page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('设置');
    await expectPage(page, 'settings', { avatars: true });
  });

  test('room loading artwork decodes while joining from home', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await expectPageArtDecoded(page, true);
    // Hold the room lookup so that the loading screen stays mounted for the decode check.
    await page.evaluate(() => {
      const send = window.fetch.bind(window);
      window.fetch = (input, init) =>
        new URL(input instanceof Request ? input.url : input, location.href).pathname.endsWith(
          '/room/get',
        )
          ? new Promise<Response>(() => undefined)
          : send(input, init);
    });
    await openJoinRoomDialog(page);
    await enterRoomCodeViaNumPad(page, '1234');
    await submitJoinRoom(page);
    await expect(page.getByTestId(TESTIDS.loadingScreen)).toContainText('正在查找房间');
    await expectPageArtDecoded(page, false);
  });

  test('settings with statistics', async ({ app }) => {
    await bindVisualAccount(app.page, 'visual-settings');
    await expect(app.page.getByTestId(TESTIDS.settingsStatsEntry)).toBeVisible();
    await expectPage(app.page, 'settings-statistics', { avatars: true });
    // Every key of the page held: the collection and account entries, the header.
    await expectPagePressed(app.page, 'settings-statistics-pressed', '[data-press]', {
      avatars: true,
    });
    await openPersonalStats(app.page);
    await expectPage(app.page, 'personal-statistics');
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    // The pack tabs of this bound account (an anonymous one sees no packs), the current one and
    // the other: captured tab by tab, as the pack stack below is printed at random.
    await gotoWithRetry(app.page, '/gacha');
    const currentPackTab = app.page.getByTestId(TESTIDS.gachaPackTab('normal'));
    const otherPackTab = app.page.getByTestId(TESTIDS.gachaPackTab('golden'));
    await expect(currentPackTab).toHaveAttribute('aria-selected', 'true');
    await app.page.mouse.move(0, 0);
    const packTabs = pressKeysOf(TESTIDS.gachaPackTab, 'normal');
    await holdPressed(app.page, packTabs);
    await expect(currentPackTab).toHaveScreenshot('gacha-pack-tab-current-pressed.png');
    await expect(otherPackTab).toHaveScreenshot('gacha-pack-tab-other-pressed.png');
    await expectHeldKeysReadable(app.page, packTabs);
  });

  // The match history (docs/DESIGN.md「历史对局」), on the B sample's data: dates read in UTC+8.
  test.describe('match history', () => {
    test.use({ timezoneId: MATCH_TIME_ZONE });

    // A werewolf list (no outcome: the date and a chevron, no recent form) with a next page, and
    // a 12-seat table: four wolves, four gods, three villagers (each block without an orphan
    // seat) and a third-party seat; long and missing names, the viewer's seat in red.
    test('match history, werewolf list and 12-seat table', async ({ app }) => {
      const { page } = app;
      await routeWerewolfHistory(page);
      await openMatchHistory(page, 'werewolf');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('45'))).toContainText('练习局');
      await page.mouse.move(0, 0);
      await expectPage(page, 'match-history-list');
      await page.getByTestId(TESTIDS.matchHistoryEntry('50')).click();
      const detail = page.getByTestId(TESTIDS.matchHistoryDetail);
      await expect(detail).toContainText('匿名玩家');
      await expect(page.getByTestId(TESTIDS.matchHistoryTile(6))).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expectPage(page, 'match-history-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
      await scrollMatchTableToEnd(page, 11);
      await expectPage(page, 'match-history-detail-end', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // A two-side game: the recent form over the first page, the stamps, a practice match; one
    // card held down while the next page loads. Each table below is the only sheet its page
    // opens, from the page's top (the click scrolls its card into view behind the sheet), on a
    // page that captured nothing before it: a sheet reopened after Escape, opened from a card
    // scrolled to the top, or opened after the list's own captures has drawn its body about 0.3px
    // apart, or its portraits resampled differently, from run to run in Chromium, for a reason
    // not found.
    test('match history, avalon list', async ({ app }) => {
      const { page } = app;
      const secondPage = Promise.withResolvers<void>();
      await routeAvalonHistory(page, secondPage.promise);
      await openMatchHistory(page, 'avalon');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('100'))).toContainText('梅林');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toHaveAttribute('aria-busy', 'true');
      // Back to the top: the page bar stays on screen, so a full-page capture taken scrolled
      // down would print it over the list.
      await page.evaluate(() => window.scrollTo(0, 0));
      await expectPagePressed(
        page,
        'match-history-avalon-list-pressed',
        `[data-press][data-testid="${TESTIDS.matchHistoryEntry('99')}"]`,
      );
      await page.mouse.move(0, 0);
    });

    // The open history's side winning (the winners' block first).
    test('match history, avalon table', async ({ app }) => {
      const { page } = app;
      await routeAvalonHistory(page, Promise.resolve());
      await openMatchHistory(page, 'avalon');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId(TESTIDS.matchHistoryEntry('100')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('好人获胜');
      await expectPage(page, 'match-history-avalon-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // The other side winning: the open history's side lost.
    test('match history, avalon table the other side won', async ({ app }) => {
      const { page } = app;
      await routeAvalonHistory(page, Promise.resolve());
      await openMatchHistory(page, 'avalon');
      await page.getByTestId(TESTIDS.matchHistoryMore).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByTestId(TESTIDS.matchHistoryEntry('99')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('坏人获胜');
      await expectPage(page, 'match-history-avalon-detail-other', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // A two-team game: the three stamps and the drawn table (the gold banner, both teams' blocks
    // in their team ink).
    test('match history, decrypto list and drawn table', async ({ app }) => {
      const { page } = app;
      await routeDecryptoHistory(page);
      await openMatchHistory(page, 'decrypto');
      await expect(page.getByTestId(TESTIDS.matchHistoryEntry('10'))).toBeVisible();
      await page.mouse.move(0, 0);
      await expectPage(page, 'match-history-decrypto-list');
      await page.getByTestId(TESTIDS.matchHistoryEntry('9')).click();
      await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('平局');
      await expectPage(page, 'match-history-decrypto-detail', {
        avatars: true,
        randomText: 'hide',
        extent: 'viewport',
      });
    });

    // Games without roles: each card heads with the game's own count, the cover in place of art
    // (你画我猜 and 画里有话 on the sample's data; 瞎掰王, 画画接龙, 故事接龙 and 找不同 with
    // their own counts).
    test('match history, games without roles', async ({ app }) => {
      const { page } = app;
      const rows = (
        list: readonly (readonly [number, string, number, number, object, boolean])[],
      ) =>
        list.map(([day, time, playerCount, seat, facts, practice], index) => ({
          ...matchAt(String(20 - index), day, time, practice),
          ...matchSeat(seat, facts),
          playerCount,
        }));
      const games = [
        [
          'drawguess',
          rows([
            [15, '20:12', 8, 3, { score: 286, details: { rank: 1 } }, false],
            [14, '22:31', 6, 1, { score: 140, details: { rank: 4 } }, false],
            [13, '21:05', 4, 2, { score: 95, details: { rank: 2 } }, true],
            [12, '19:48', 10, 7, { score: 210, details: { rank: 2 } }, false],
          ]),
        ],
        [
          'drawbluff',
          rows([
            [15, '21:40', 7, 4, { details: { correctGuesses: 3, fooledPlayers: 2 } }, false],
            [14, '22:05', 6, 1, { details: { correctGuesses: 0, fooledPlayers: 5 } }, false],
            [13, '20:50', 4, 3, { details: { correctGuesses: 2, fooledPlayers: 0 } }, true],
            [11, '23:10', 9, 6, { details: { correctGuesses: 5, fooledPlayers: 1 } }, false],
          ]),
        ],
        [
          'fibking',
          rows([
            [
              15,
              '21:30',
              6,
              2,
              { details: { fibberRounds: 2, guesserRounds: 3, honestRounds: 1 } },
              false,
            ],
            [
              14,
              '20:10',
              4,
              4,
              { details: { fibberRounds: 1, guesserRounds: 2, honestRounds: 0 } },
              true,
            ],
          ]),
        ],
        [
          'pictionary',
          rows([
            [15, '21:30', 6, 2, { details: { drawingSubmissions: 3, textSubmissions: 2 } }, false],
            [14, '20:10', 4, 4, { details: { drawingSubmissions: 2, textSubmissions: 2 } }, true],
          ]),
        ],
        [
          'storyrelay',
          rows([
            [15, '21:30', 6, 2, { details: { paragraphsSubmitted: 4 } }, false],
            [14, '20:10', 4, 4, { details: { paragraphsSubmitted: 3 } }, true],
          ]),
        ],
        [
          'spotmatch',
          rows([
            [
              15,
              '21:30',
              6,
              2,
              { outcome: 'win', details: { correctCards: 7, mistakes: 2 } },
              false,
            ],
            [
              14,
              '20:10',
              4,
              4,
              { outcome: 'loss', details: { correctCards: 3, mistakes: 4 } },
              true,
            ],
          ]),
        ],
      ] as const;
      for (const [gameType, items] of games) await routeMatchHistory(page, gameType, items, []);
      await openSettingsWithStatistics(page);
      await page.getByTestId(TESTIDS.matchHistoryTab).click();
      for (const [gameType] of games) {
        await pickStatsGame(page, gameType);
        await expect(page.getByTestId(TESTIDS.matchHistoryEntry('20'))).toBeVisible();
        await page.mouse.move(0, 0);
        await expectPage(page, `match-history-${gameType}-list`);
      }
    });

    // No match yet: the game's cover and one line, nothing more.
    test('match history, empty', async ({ app }) => {
      const { page } = app;
      await routeMatchHistory(page, 'werewolf', [], []);
      await openMatchHistory(page, 'werewolf');
      await expect(page.getByTestId(TESTIDS.matchHistoryEmpty)).toHaveText('还没有狼人杀对局');
      await expectPage(page, 'match-history-empty');
    });
  });

  // The game drop-down's pick sheet: twelve games with their cover or icon, the default game picked.
  test('settings statistics game sheet', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await openSelectSheet(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-stats-11', { randomText: 'hide', extent: 'viewport' });
  });

  test('appearance', async ({ app }) => {
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await expectPage(app.page, 'appearance', { avatars: true });
    // Each cell keeps its rarity glow (inline --rest-shadow) under the press.
    await expectPagePressed(app.page, 'appearance-pressed', pressKeysIn(TESTIDS.appearanceScreen), {
      avatars: true,
    });
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.raritySelect));
  });

  // The frame grid of an account with every reward unlocked (appearance is read-only for guests):
  // 潮生珊瑚 (a mythic frame reaching the cell's corner) picked, its 已选 badge and the none cell's
  // 已装备 drawn above the art; scrolled, a row cut by the viewport's edge still shows its frames
  // (cells show baked stills, `RewardStill`).
  test('appearance frames', async ({ app }) => {
    await app.page.route('**/api/user/stats', async (route) => {
      // The real response with only its unlocks replaced: it keeps the API's status and CORS
      // headers (the API is on another origin than the page).
      const response = await route.fetch();
      const stats: unknown = await response.json();
      if (typeof stats !== 'object' || stats === null) throw new Error('stats is not an object');
      await route.fulfill({ response, json: { ...stats, unlockedItems: ALL_REWARD_IDS } });
    });
    await bindVisualAccount(app.page, 'visual-appearance');
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await app.page.getByTestId(TESTIDS.cosmeticTab('frame')).click();
    await app.page.getByTestId(TESTIDS.appearanceStillCell('coralTide')).click();
    await app.page.mouse.move(0, 0);
    await expectPage(app.page, 'appearance-frames', { avatars: true, extent: 'viewport' });
    await app.page.getByTestId(TESTIDS.appearancePanel).evaluate((panel, scrollPx) => {
      panel.scrollTop = scrollPx;
    }, APPEARANCE_FRAMES_SCROLL_PX);
    await expectPage(app.page, 'appearance-frames-scrolled', { avatars: true, extent: 'viewport' });
  });

  test('gacha', async ({ app }) => {
    await openPackPreview(app.page);
    await expect(app.page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('卡包');
    await expectPage(app.page, 'gacha');
    // The pool tabs with their pack counts (selected and not), the shard row.
    await expectPagePressed(app.page, 'gacha-pressed', pressKeysIn(TESTIDS.gachaScreen));
  });

  test('werewolf encyclopedia', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await expect(app.page.getByTestId(TESTIDS.encyclopediaScreenRoot)).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia');
  });

  // The faction filter is a drop-down on its own row under the segments, one width for every faction.
  test('werewolf encyclopedia roles', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    const factions = app.page.getByTestId(TESTIDS.encyclopediaFactionSelect);
    await expect(factions).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-roles');
    await expectSelectFitsEveryOption(factions);
  });

  // The board category filter is a drop-down on its own row, one width for every category.
  test('werewolf encyclopedia boards', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('boards')).click();
    const categories = app.page.getByTestId(TESTIDS.boardsGuideCategorySelect);
    await expect(categories).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-boards');
    await expectSelectFitsEveryOption(categories);
  });

  // Avalon's two factions share the werewolf encyclopedia's faction filter: the same drop-down.
  test('avalon encyclopedia roles', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/avalon/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    const factions = app.page.getByTestId(TESTIDS.encyclopediaFactionSelect);
    await expect(factions).toBeVisible();
    await expectPage(app.page, 'avalon-encyclopedia-roles');
    await expectSelectFitsEveryOption(factions);
    // Its pick sheet: three rows, plain text.
    await openSelectSheet(factions);
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-avalon-3', { randomText: 'hide', extent: 'viewport' });
  });

  // The room settings dialog is a session game's config form inside PanelDialog
  // (createGameConfigScreen), its reset key on a row of its own.
  test('room settings dialog', async ({ app }) => {
    const { page } = app;
    const room = await enterSessionRoom(page, 'avalon');
    await room.openSettings();
    await expect(page.getByTestId(TESTIDS.gameConfigSubmit('avalon'))).toHaveText('保存设置');
    await expectPage(page, 'avalon-room-settings-dialog', { avatars: true });
  });

  // The picker's entry page on an unfolded foldable: the boxes stop at their art's height, centred
  // on their shelves, inside the 600px content width.
  test('game picker entry at 720px', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 720, height: 900 });
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectGameBoxesStandOnShelves(page);
    await expectGameBoxSizesMatchLayout(page);
    await expectPage(page, 'game-picker-entry-720');
  });

  // The guide's picker: its entry boxes count the party tools with the mini games (3 / 10), and its
  // mini shelf holds ten boxes.
  test('game picker for the guide', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeGuideButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByTestId(TESTIDS.gamePickerEntryBox('mini'))).toHaveAccessibleName(
      '小游戏，10 款',
    );
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-guide-entry');
    await page.getByTestId(TESTIDS.gamePickerEntryBox('mini')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(page.getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`))).toHaveCount(
      10,
    );
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-guide-mini');
  });

  test('game picker shelves, werewolf board picker, config and 12-seat lobby', async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    // The Home tap leaves the pointer over the first box; its hover is not the still.
    await page.mouse.move(0, 0);
    await expectGameBoxesStandOnShelves(page);
    await expectGameBoxSizesMatchLayout(page);
    await expectPage(page, 'game-picker-entry');
    // The anonymous sign-in on Home carried on into the room flow, which is its feedback: no toast.
    await expect(page.getByTestId(TESTIDS.toast)).toHaveCount(0);
    // A short viewport can scroll; both boxes must still stand on their own boards.
    await page.setViewportSize({ width: 320, height: 568 });
    await expectGameBoxesStandOnShelves(page);
    await expectGameBoxSizesMatchLayout(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId(TESTIDS.gamePickerEntryBox('mini')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toBeVisible();
    // The box tap leaves the pointer over the shelf; its hover is not the still.
    await page.mouse.move(0, 0);
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-mini');
    expect(await shelfColumns(page, 'mini')).toBe(3);
    // A keyboard-focused box shows its whole ring over the board it stands on (a row's first box,
    // whose own slot draws that board).
    const focusedBox = page.getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`)).nth(3);
    await focusFromKeyboard(page, focusedBox);
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('mini'))).toHaveScreenshot(
      'game-picker-mini-focus.png',
    );
    await focusedBox.blur();
    // A narrow phone: three columns would stand the boxes narrower than their least width, so the
    // mini shelf stands two to a row, its last row from the left (GameCabinet.css).
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await shelfColumns(page, 'mini')).toBe(2);
    await expectGameBoxesStandOnShelves(page);
    await expectPage(page, 'game-picker-mini-320');
    // Two to a row, the shelf outgrows a 320×568 screen: a box of the first row scrolled to the
    // top of the document (the alignment Playwright's click retries use) stops below the sticky
    // header, not under it (ScreenHeader.css scroll padding). The scroll must land where it
    // asks, short of the page's end (a later row's scroll reaches the end, the boxes now
    // shorter), or the check would hold for any header.
    await expectScrolledBoxClearsHeader(
      page,
      page.getByTestId(new RegExp(`^${TESTIDS.gameModePickerOption('')}`)).nth(0),
    );
    // An enlarged text size (125%, 200%) leaves the shelf as it is: the names are printed in the
    // pictures, and the columns follow the width alone.
    await setRootTextScale(page, 125);
    expect(await shelfColumns(page, 'mini')).toBe(2);
    await expectGameBoxesStandOnShelves(page);
    await setRootTextScale(page, 200);
    expect(await shelfColumns(page, 'mini')).toBe(2);
    await expectGameBoxesStandOnShelves(page);
    await setRootTextScale(page, 100);
    // A screen under 280px (a zoomed page): the mini boxes stand one to a row, each at its share
    // of the shelf, centred.
    await page.setViewportSize({ width: 270, height: 568 });
    expect(await shelfColumns(page, 'mini')).toBe(1);
    await expectGameBoxesStandOnShelves(page);
    await expectGameBoxSizesMatchLayout(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goBack();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.getByTestId(TESTIDS.gamePickerEntryBox('main')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('main'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expectGameBoxesStandOnShelves(page);
    await expectHeroOutranksHalves(page);
    await expectPage(page, 'game-picker-main');
    await expectGameBoxSizesMatchLayout(page);
    // The main shelf at 320×568: two half boxes would stand narrower than their least width, so
    // each stands alone on its row at its share of the shelf, centred and smaller than the hero;
    // an enlarged text size changes nothing.
    await page.setViewportSize({ width: 320, height: 568 });
    expect(await shelfColumns(page, 'main')).toBe(1);
    await expectGameBoxesStandOnShelves(page);
    await expectHeroOutranksHalves(page);
    await expectGameBoxSizesMatchLayout(page);
    await setRootTextScale(page, 125);
    expect(await shelfColumns(page, 'main')).toBe(1);
    await expectGameBoxesStandOnShelves(page);
    await expectHeroOutranksHalves(page);
    await expectPage(page, 'game-picker-main-320-text-125');
    await setRootTextScale(page, 200);
    expect(await shelfColumns(page, 'main')).toBe(1);
    await expectGameBoxesStandOnShelves(page);
    await expectHeroOutranksHalves(page);
    await setRootTextScale(page, 100);
    await page.setViewportSize({ width: 300, height: 568 });
    expect(await shelfColumns(page, 'main')).toBe(1);
    await expectGameBoxesStandOnShelves(page);
    await expectHeroOutranksHalves(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goBack();
    await selectGameMode(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    // The game-picker tap leaves the pointer over the first card; its hover is not the still.
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-picker');
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await expectPage(page, 'werewolf-config');
    await config.clickCreate();
    await waitForRoomScreenReady(page, { entry: 'created' });
    const room = new RoomPage(page);
    await room.seatAt(0);
    // Werewolf is the one game whose specs fill seats with bots (e2e rules).
    await room.clickRoomActionAndConfirm(
      TESTIDS.roomFillBotsButton,
      '填充机器人？',
      'room.seat.fillBots',
    );
    await room.expectSeatCount(12);
    await room.expectSeatOccupied(11);
    await expectPage(page, 'werewolf-room-lobby-12', { avatars: true });
  });

  // A step of a panel's flow is pushed in the same sheet (docs/DESIGN.md「浮层」): its back key
  // and title replace the panel's heading, and the panel's footer gives way to the step's.
  test('werewolf room settings with the board picker pushed', async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await config.clickCreate();
    await waitForRoomScreenReady(page, { entry: 'created' });
    await new RoomPage(page).openSettings();
    await config.waitForEditDialog();
    await config.clickTemplatePill();
    await boardPicker.waitForReady();
    await expect(page.getByTestId(TESTIDS.panelSubpageBack)).toBeFocused();
    await movePointerOffSheet(page);
    await expectPage(page, 'werewolf-room-settings-board-picker', { avatars: true });
  });

  // Before the tools start, the room's guide (玩法) stands in the lookup bar, as in every lobby.
  test('toolbox room before the tools start', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
    await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
    await new RoomPage(page).waitForReady('created');
    await expect(
      page
        .getByTestId(TESTIDS.roomActionZoneLookups)
        .getByTestId(TESTIDS.roomGuideButton('toolbox')),
    ).toBeVisible();
    await expectPage(page, 'toolbox-room-lobby', { avatars: true });
  });

  // A pushed step's own tabs sit in its tab row under its title, outside the scrolling body.
  test('toolbox room settings with the identity setup pushed', async ({ app }) => {
    const { page } = app;
    await openToolboxIdentitySetup(page);
    await movePointerOffSheet(page);
    await expectPage(page, 'toolbox-room-settings-identity-setup', { avatars: true });
    // Any number of identities is one drop-down in the fixed row, one width for every identity.
    const identities = page.getByTestId(TESTIDS.toolboxIdentitySelect);
    const startCount = await selectOptionCount(identities);
    for (let added = 1; added <= TOOLBOX_IDENTITIES_ADDED; added += 1) {
      await page.getByTestId(TESTIDS.toolboxIdentityAddButton).click();
      // A new identity is picked at once and, unnamed, shows as「身份 n」(toolboxIdentityDraft).
      await expect(await selectValueOf(identities)).toHaveText(`身份 ${startCount + added}`);
    }
    expect(await selectOptionCount(identities)).toBe(startCount + TOOLBOX_IDENTITIES_ADDED);
    await expectSelectFitsEveryOption(identities);
    // A name of the longest length ends in an ellipsis inside the row; the field stays on screen.
    await page.getByTestId(TESTIDS.toolboxIdentityNameField).fill(LONGEST_TOOLBOX_IDENTITY_NAME);
    // The shown value holds the whole name; CSS cuts it to an ellipsis.
    await expect(await selectValueOf(identities)).toHaveText(LONGEST_TOOLBOX_IDENTITY_NAME);
    const field = await identities.boundingBox();
    if (field === null) throw new Error('the identity drop-down must be laid out');
    const viewport = page.viewportSize();
    if (viewport === null) throw new Error('the visual project sets a viewport');
    expect(field.x + field.width).toBeLessThanOrEqual(viewport.width);
  });

  // The identity sheet at the most identities: opens on the picked row, wraps a long name.
  test('toolbox identity sheet with the most identities', async ({ app }) => {
    test.setTimeout(120_000);
    const { page } = app;
    const identities = await fillToolboxIdentitiesToMax(page);
    await expectSheetOpensOnPicked(identities);
    await movePointerOffSheet(page);
    await expectPage(page, 'select-sheet-toolbox-30', { randomText: 'hide', extent: 'viewport' });
    const sheet = await selectSheetOf(identities);
    // The long name wraps inside its row: taller than a one-line row, nothing sideways.
    const rows = await selectRowsOf(identities, sheet);
    const [firstRow] = rows;
    const longRow = rows.at(-1);
    if (firstRow === undefined || longRow === undefined) throw new Error('the sheet lists rows');
    const oneLine = await firstRow.boundingBox();
    const wrapped = await longRow.boundingBox();
    if (oneLine === null || wrapped === null) throw new Error('the rows must be laid out');
    expect(wrapped.height).toBeGreaterThan(oneLine.height);
    await expectNoInlineOverflow(longRow);
    // Closing returns focus to the trigger.
    await closeSelectSheet(sheet);
    await expect(identities).toBeFocused();
  });

  // A draft written deep in a partly open panel holds its close like a form's: 放弃修改？
  test('home feedback draft asks before the panel closes', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await page.getByTestId(TESTIDS.homeAnnouncementButton).click();
    await page.getByTestId(TESTIDS.homeAnnouncementTab('feedback')).click();
    await page.getByTestId(TESTIDS.feedbackNewButton).click();
    await page.getByTestId(TESTIDS.feedbackInput).fill('房间里的抽屉往下拖时有点卡');
    await page.getByTestId(TESTIDS.homeAnnouncementCloseButton).click();
    const alert = page.getByTestId(TESTIDS.alertModal);
    await expect(alert.getByTestId(TESTIDS.alertTitle)).toHaveText('放弃修改？');
    await movePointerOffSheet(page);
    await expectPage(page, 'home-feedback-discard-confirm', { avatars: true });
  });
});

// An empty seat's rest edge is dashed: held under forced colours it draws the dotted press ring
// (press.css), a line no rest edge uses, so the press does not read as the seat at rest.
test.describe('Visual — room seat board, forced colours', () => {
  test.use({ forcedColors: 'active' });

  test('empty seat pressed', async ({ app }) => {
    const { page } = app;
    const room = await enterSessionRoom(page, 'pictionary');
    // The host sits at most at the first seat of a new room: the second is empty.
    const seat = room.getSeatTile(1);
    await expect(seat).toHaveAttribute('data-empty', 'true');
    await seat.hover();
    await expect(seat).toHaveScreenshot('room-seat-forced-colors-empty.png');
    await page.mouse.down();
    await expect(seat).toHaveScreenshot('room-seat-forced-colors-empty-pressed.png');
    await page.mouse.up();
  });
});

// Settings rows and the separate records page's game picker on iPhone.
test.describe('Visual — settings, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('settings with statistics, WebKit', async ({ app }) => {
    await bindVisualAccount(app.page, 'visual-settings');
    await expect(app.page.getByTestId(TESTIDS.settingsStatsEntry)).toBeVisible();
    await expectPage(app.page, 'settings-statistics-webkit-iphone', { avatars: true });
    await openPersonalStats(app.page);
    await expectPage(app.page, 'personal-statistics-webkit-iphone');
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
  });

  test('settings statistics game sheet, WebKit', async ({ app }) => {
    await openSettingsWithStatistics(app.page);
    await openSelectSheet(app.page.getByTestId(TESTIDS.settingsStatsGameSelect));
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-stats-11-webkit-iphone', {
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  test('toolbox identity sheet with the most identities, WebKit', async ({ app }) => {
    test.setTimeout(120_000);
    const identities = await fillToolboxIdentitiesToMax(app.page);
    await expectSheetOpensOnPicked(identities);
    await movePointerOffSheet(app.page);
    await expectPage(app.page, 'select-sheet-toolbox-30-webkit-iphone', {
      randomText: 'hide',
      extent: 'viewport',
    });
  });
});

// The match history on iPhone WebKit (docs/DESIGN.md「历史对局」), on the B sample's data: the
// cards' tilted serif stamps, the recent form, a card held down and the tables' seat grids.
test.describe('Visual — match history, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test.use({ timezoneId: MATCH_TIME_ZONE });

  test('match history, avalon list and table, WebKit', async ({ app }) => {
    const { page } = app;
    const secondPage = Promise.withResolvers<void>();
    await routeAvalonHistory(page, secondPage.promise);
    await openMatchHistory(page, 'avalon');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('100'))).toContainText('梅林');
    await page.getByTestId(TESTIDS.matchHistoryMore).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryMore)).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => window.scrollTo(0, 0));
    // WebKit has no forced :active (holdPressed drives Chromium's DevTools protocol): the list
    // is captured at rest while the next page loads.
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-avalon-list-loading-webkit-iphone');
    secondPage.resolve();
    await page.getByTestId(TESTIDS.matchHistoryEntry('100')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('好人获胜');
    await expectPage(page, 'match-history-avalon-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  test('match history, werewolf list and 12-seat table, WebKit', async ({ app }) => {
    const { page } = app;
    await routeWerewolfHistory(page);
    await openMatchHistory(page, 'werewolf');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('50'))).toContainText('预言家');
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-list-webkit-iphone');
    await page.getByTestId(TESTIDS.matchHistoryEntry('50')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('匿名玩家');
    await expectPage(page, 'match-history-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
    await scrollMatchTableToEnd(page, 11);
    await expectPage(page, 'match-history-detail-end-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });

  test('match history, decrypto list and drawn table, WebKit', async ({ app }) => {
    const { page } = app;
    await routeDecryptoHistory(page);
    await openMatchHistory(page, 'decrypto');
    await expect(page.getByTestId(TESTIDS.matchHistoryEntry('10'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'match-history-decrypto-list-webkit-iphone');
    await page.getByTestId(TESTIDS.matchHistoryEntry('9')).click();
    await expect(page.getByTestId(TESTIDS.matchHistoryDetail)).toContainText('平局');
    await expectPage(page, 'match-history-decrypto-detail-webkit-iphone', {
      avatars: true,
      randomText: 'hide',
      extent: 'viewport',
    });
  });
});
