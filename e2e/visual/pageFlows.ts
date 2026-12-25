import { randomUUID } from 'node:crypto';

import { type Locator, type Page, type Route } from '@playwright/test';

import { type WerewolfPublicStats } from '../../packages/game-engine/src/games/werewolf/public';
import { REWARD_POOL } from '../../packages/game-engine/src/product/rewards/catalog';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import { expectNoInlineOverflow } from './capture';

/** Identities added to the default set: more than a phone row of tabs would hold. */
export const TOOLBOX_IDENTITIES_ADDED = 8;

/**
 * Identities added to the default one to reach the most a toolbox allows (30,
 * `TOOLBOX_IDENTITY_LIMITS.maxIdentityTypes`, game-engine toolbox state/types.ts).
 */
const TOOLBOX_IDENTITY_MAX_ADDED = 29;

/** A name of the toolbox's longest length (`TOOLBOX_IDENTITY_LIMITS.nameMaxLength`, 20). */
export const LONGEST_TOOLBOX_IDENTITY_NAME = '午夜钟楼下独自守夜的白发老守墓人和他的猫';

/** Fixed werewolf camp counts for 我的战绩 (20 games: 30% / 25% / 35% / 10%). */
const SETTINGS_WEREWOLF_STATS: WerewolfPublicStats = {
  gameType: 'werewolf',
  campStats: { total: 20, counts: { wolf: 6, god: 5, villager: 7, third: 2 } },
  nextVisibilityAt: null,
};

/**
 * The match history's sample data (the B「战报牌」sample, docs/DESIGN.md「历史对局」): the
 * history tests below pin the browser to UTC+8, so a match's `day` and `time` read as written.
 */
export const MATCH_TIME_ZONE = 'Asia/Shanghai';

const MATCH_UTC_OFFSET_HOURS = 8;

/** A finished match's list fields, completed on 2026-12-`day` at `time` (「22:41」) in UTC+8. */
export function matchAt(matchId: string, day: number, time: string, practice = false) {
  const [hours, minutes] = time.split(':').map(Number);
  if (hours === undefined || minutes === undefined) {
    throw new Error(`[FAIL-FAST] Bad match time ${time}`);
  }
  const completedAt = Date.UTC(2026, 11, day, hours - MATCH_UTC_OFFSET_HOURS, minutes);
  return { matchId, completedAt, practice };
}

/** One recorded seat (`seat` as shown, from 1); every fact the game does not record is null. */
export function matchSeat(
  seat: number,
  facts: {
    readonly role?: string;
    readonly team?: string;
    readonly outcome?: 'win' | 'loss' | 'draw' | null;
    readonly score?: number;
    readonly details?: Readonly<Record<string, number>>;
  },
) {
  return {
    seat: seat - 1,
    role: facts.role ?? null,
    team: facts.team ?? null,
    outcome: facts.outcome ?? null,
    score: facts.score ?? null,
    details: facts.details ?? null,
  };
}

/** A table's player: name null for an anonymous player, avatar a builtin portrait id or null. */
function matchPlayer(
  seat: ReturnType<typeof matchSeat>,
  displayName: string | null,
  avatar: string | null,
  { isSelf = false, isTarget = false }: { readonly isSelf?: boolean; readonly isTarget?: boolean },
) {
  return {
    ...seat,
    displayName,
    avatarUrl: avatar === null ? null : `builtin://${avatar}`,
    isSelf,
    isTarget,
  };
}

interface MatchDetailFixture {
  readonly matchId: string;
  readonly completedAt: number;
  readonly practice: boolean;
  readonly roomCode: string;
  readonly players: readonly object[];
}

/**
 * Serves `gameType`'s match history: the first page (`items`, then `nextCursor`), a second page
 * that waits for `secondPage` (empty), and each table in `details` at its match id.
 */
export async function routeMatchHistory(
  page: Page,
  gameType: string,
  items: readonly object[],
  details: readonly MatchDetailFixture[],
  {
    nextCursor = null,
    secondPage,
  }: { readonly nextCursor?: string | null; readonly secondPage?: Promise<void> } = {},
): Promise<void> {
  await page.route(
    new RegExp(`/api/games/${gameType}/users/[^/]+/history(\\?.*)?$`),
    async (route) => {
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      if (cursor !== null) {
        if (secondPage === undefined) throw new Error('[FAIL-FAST] No second page was planned');
        await secondPage;
        await fulfillApi(route, { items: [], nextCursor: null });
        return;
      }
      await fulfillApi(route, { items, nextCursor });
    },
  );
  for (const detail of details) {
    await page.route(
      new RegExp(`/api/games/${gameType}/users/[^/]+/history/${detail.matchId}$`),
      (route) => fulfillApi(route, detail),
    );
  }
}

/**
 * Answers an API request with `json`: the real response's status line and headers are kept (the
 * API is on another origin, so its CORS headers must stay), its body and status replaced.
 */
async function fulfillApi(route: Route, json: object): Promise<void> {
  const response = await route.fetch();
  await route.fulfill({ response, status: 200, json });
}

const LONGEST_MATCH_NAME = '这个昵称真的非常非常长也要完整展示出来';

/**
 * A werewolf history (no outcome): ten matches and a next page, one a practice table; the first
 * match's 12-seat table with four wolves, four gods, three villagers and a third-party seat, long
 * and missing names, the viewer the player whose history is open (seat 7).
 */
export async function routeWerewolfHistory(page: Page): Promise<void> {
  const list = [
    [15, '22:41', 12, 7, 'seer', 'god', false],
    [15, '21:03', 12, 3, 'wolfKing', 'wolf', false],
    [14, '23:58', 12, 11, 'cupid', 'third', false],
    [14, '22:10', 12, 1, 'villager', 'villager', false],
    [13, '20:30', 9, 5, 'witch', 'god', false],
    [12, '21:15', 5, 2, 'wolf', 'wolf', true],
    [11, '22:45', 12, 12, 'wolfRobot', 'wolf', false],
    [10, '20:05', 10, 9, 'hunter', 'god', false],
    [8, '23:20', 12, 4, 'wildChild', 'third', false],
    [6, '19:40', 12, 6, 'guard', 'god', false],
  ] as const;
  const items = list.map(([day, time, playerCount, seat, role, team, practice], index) => ({
    ...matchAt(String(50 - index), day, time, practice),
    ...matchSeat(seat, { role, team }),
    playerCount,
  }));
  const table = [
    [1, '小林', 'piper', 'villager', 'villager'],
    [2, LONGEST_MATCH_NAME, null, 'wolf', 'wolf'],
    [3, '阿什·骷髅法师', 'crow', 'wolfKing', 'wolf'],
    [4, null, null, 'witch', 'god'],
    [5, '今晚不刀我好吗', 'dancer', 'hunter', 'god'],
    [6, '夜猫子', 'psychic', 'villager', 'villager'],
    [7, '小王', 'plagueDoctor', 'seer', 'god'],
    [8, '狼队友别跳了求你了', 'knight', 'hiddenWolf', 'wolf'],
    [9, '平民本民', null, 'villager', 'villager'],
    [10, '守护者', 'idiot', 'guard', 'god'],
    [11, 'MoonlightWanderer', 'thief', 'cupid', 'third'],
    [12, '机械之心', 'wildChild', 'wolfRobot', 'wolf'],
  ] as const;
  await routeMatchHistory(
    page,
    'werewolf',
    items,
    [
      {
        ...matchAt('50', 15, '22:41'),
        roomCode: '4827',
        players: table.map(([seat, name, avatar, role, team]) =>
          matchPlayer(matchSeat(seat, { role, team }), name, avatar, {
            isSelf: seat === 7,
            isTarget: seat === 7,
          }),
        ),
      },
    ],
    { nextCursor: 'more' },
  );
}

/**
 * An Avalon history seen from another player's profile: ten matches (one practice) and a second
 * page that waits for `secondPage`; the first match's 7-seat table won by the good side, the
 * second's (the same seats) won by the evil side; the open history is seat 4's, the viewer seat 6.
 */
export async function routeAvalonHistory(page: Page, secondPage: Promise<void>): Promise<void> {
  const list = [
    [15, '23:12', 7, 4, 'merlin', 'good', 'win', false],
    [15, '22:20', 7, 2, 'assassin', 'evil', 'loss', false],
    [14, '21:48', 10, 9, 'loyalServant', 'good', 'win', false],
    [14, '20:55', 10, 1, 'morgana', 'evil', 'win', false],
    [13, '22:02', 5, 3, 'percival', 'good', 'loss', true],
    [12, '23:30', 8, 6, 'loyalServant', 'good', 'loss', false],
    [11, '21:10', 9, 8, 'mordred', 'evil', 'win', false],
    [10, '22:40', 6, 5, 'oberon', 'evil', 'loss', false],
    [9, '21:30', 7, 7, 'minion', 'evil', 'win', false],
    [8, '20:15', 8, 2, 'merlin', 'good', 'win', false],
  ] as const;
  const items = list.map(
    ([day, time, playerCount, seat, role, team, outcome, practice], index) => ({
      ...matchAt(String(100 - index), day, time, practice),
      ...matchSeat(seat, { role, team, outcome }),
      playerCount,
    }),
  );
  const table = [
    [1, '小明', 'piper', 'loyalServant', 'good'],
    [2, '坏人先投反对', 'crow', 'assassin', 'evil'],
    [3, LONGEST_MATCH_NAME, null, 'percival', 'good'],
    [4, '湖中仙女', 'dancer', 'merlin', 'good'],
    [5, null, null, 'morgana', 'evil'],
    [6, '小王', 'plagueDoctor', 'loyalServant', 'good'],
    [7, '奥伯伦本伦', 'knight', 'oberon', 'evil'],
  ] as const;
  const tableWonBy = (winner: 'good' | 'evil') =>
    table.map(([seat, name, avatar, role, team]) =>
      matchPlayer(
        matchSeat(seat, { role, team, outcome: team === winner ? 'win' : 'loss' }),
        name,
        avatar,
        { isSelf: seat === 6, isTarget: seat === 4 },
      ),
    );
  await routeMatchHistory(
    page,
    'avalon',
    items,
    [
      { ...matchAt('100', 15, '22:20'), roomCode: '2219', players: tableWonBy('good') },
      { ...matchAt('99', 15, '22:20'), roomCode: '2219', players: tableWonBy('evil') },
    ],
    { nextCursor: 'more', secondPage },
  );
}

/**
 * A Decrypto history (team and outcome, one each of win, draw and loss, one practice) and the
 * drawn match's 6-seat table; the viewer is the player whose history is open (seat 3).
 */
export async function routeDecryptoHistory(page: Page): Promise<void> {
  const list = [
    [15, '22:55', 6, 2, 'blue', 'win', false],
    [14, '21:20', 8, 5, 'purple', 'draw', false],
    [13, '20:40', 4, 1, 'purple', 'loss', true],
    [12, '22:30', 6, 4, 'blue', 'loss', false],
  ] as const;
  const items = list.map(([day, time, playerCount, seat, team, outcome, practice], index) => ({
    ...matchAt(String(10 - index), day, time, practice),
    ...matchSeat(seat, { team, outcome }),
    playerCount,
  }));
  const table = [
    [1, '小明', 'piper', 'blue'],
    [2, LONGEST_MATCH_NAME, null, 'purple'],
    [3, '小王', 'plagueDoctor', 'blue'],
    [4, '密码破译员', 'crow', 'purple'],
    [5, null, null, 'blue'],
    [6, '拦截之王', 'knight', 'purple'],
  ] as const;
  await routeMatchHistory(page, 'decrypto', items, [
    {
      ...matchAt('9', 14, '21:20'),
      roomCode: '3051',
      players: table.map(([seat, name, avatar, team]) =>
        matchPlayer(matchSeat(seat, { team, outcome: 'draw' }), name, avatar, {
          isSelf: seat === 3,
          isTarget: seat === 3,
        }),
      ),
    },
  ]);
}

/** Brings a table's last seat into the detail sheet's view (the sheet body scrolls). */
export async function scrollMatchTableToEnd(page: Page, lastSeat: number): Promise<void> {
  await page.getByTestId(TESTIDS.matchHistoryTile(lastSeat - 1)).scrollIntoViewIfNeeded();
}

/** Picks a game in the statistics card's game drop-down. */
export async function pickStatsGame(page: Page, gameType: string): Promise<void> {
  const trigger = page.getByTestId(TESTIDS.settingsStatsGameSelect);
  await openSelectSheet(trigger);
  await page.getByTestId(TESTIDS.selectOption(await selectFieldOf(trigger), gameType)).click();
  await expect(await selectSheetOf(trigger)).toBeHidden();
}

/** Opens the settings statistics' history page of `gameType`. */
export async function openMatchHistory(page: Page, gameType: string): Promise<void> {
  await openSettingsWithStatistics(page);
  if (gameType !== 'werewolf') await pickStatsGame(page, gameType);
  await page.getByTestId(TESTIDS.matchHistoryTab).click();
}

/**
 * Opens 我的战绩 through 设置. The entry renders only for a registered account, so the
 * guest binds an email (sign-up needs no verification). The local API keeps its database between
 * runs, so each run binds its own address (masked) under a fixed nickname. Camp statistics show
 * only for games that ended two hours ago, which no test run has: the werewolf stats response is
 * answered with fixed counts.
 */
export async function openSettingsWithStatistics(page: Page): Promise<void> {
  await bindVisualAccount(page, 'visual-settings');
  await openPersonalStats(page);
}

/** Enter from the registered account's settings list, not a direct URL. */
export async function openPersonalStats(page: Page): Promise<void> {
  await page.route('**/api/games/werewolf/users/*/stats', async (route) => {
    // Fetch the real response and replace only its body: it keeps the status and the CORS
    // headers of the API, which is on another origin than the page.
    const response = await route.fetch();
    await route.fulfill({ response, json: SETTINGS_WEREWOLF_STATS });
  });
  await page.getByTestId(TESTIDS.settingsStatsEntry).click();
  await expect(page.getByTestId(TESTIDS.screenHeaderTitle)).toHaveText('我的战绩');
  await expect(page.getByTestId(TESTIDS.settingsStatsCard)).toContainText('35%');
}

/**
 * Turns the guest into a registered account from 设置 (sign-up needs no verification), leaving
 * 设置 open. The local API keeps its database between runs, so each run binds its own address
 * under the fixed nickname `name`.
 */
export async function bindVisualAccount(page: Page, name: string): Promise<void> {
  await new HomePage(page).clickSettings();
  await page.getByTestId(TESTIDS.settingsBindEmailButton).click();
  const dialog = page.getByTestId(TESTIDS.loginDialog);
  await expect(dialog).toHaveAccessibleName('绑定邮箱');
  await dialog.getByTestId(TESTIDS.loginEmailInput).fill(`${name}-${randomUUID()}@example.com`);
  await dialog.getByTestId(TESTIDS.loginPasswordInput).fill(`${name}-password`);
  await dialog.getByTestId(TESTIDS.loginDisplayNameInput).fill(name);
  await dialog.getByTestId(TESTIDS.loginEmailSubmit).click();
  await expect(dialog).toBeHidden();
}

/** Every reward id, unlocked for the appearance frame grid's shots. */
export const ALL_REWARD_IDS = REWARD_POOL.map((item) => item.id);

/** Scrolls the frame grid so the panel edge and the footer each cut a row through its art at 390×844. */
export const APPEARANCE_FRAMES_SCROLL_PX = 200;

/** The element's laid-out width; it must be rendered. */
async function laidOutWidth(element: Locator): Promise<number> {
  const box = await element.boundingBox();
  if (box === null) throw new Error('the element must be laid out');
  return box.width;
}

/** A drop-down trigger's test id, the root of its sheet's and rows' ids. */
async function selectFieldOf(trigger: Locator): Promise<string> {
  const field = await trigger.getAttribute('data-testid');
  if (field === null) throw new Error('the drop-down trigger must carry a test id');
  return field;
}

/** The value a drop-down's trigger shows (`TESTIDS.selectValue` of the trigger's test id). */
export async function selectValueOf(trigger: Locator): Promise<Locator> {
  return trigger.page().getByTestId(TESTIDS.selectValue(await selectFieldOf(trigger)));
}

/** The pick sheet a drop-down's trigger opens (`TESTIDS.selectSheet` of the trigger's test id). */
export async function selectSheetOf(trigger: Locator): Promise<Locator> {
  return trigger.page().getByTestId(TESTIDS.selectSheet(await selectFieldOf(trigger)));
}

/** Opens a drop-down's pick sheet from its trigger and returns the sheet once it shows. */
export async function openSelectSheet(trigger: Locator): Promise<Locator> {
  await trigger.click();
  const sheet = await selectSheetOf(trigger);
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Closes an open pick sheet without a pick (Escape), as a user backing out. */
export async function closeSelectSheet(sheet: Locator): Promise<void> {
  await sheet.page().keyboard.press('Escape');
  await expect(sheet).toBeHidden();
}

/**
 * The rows of a drop-down's open sheet, in order, each located by its own test id
 * (`TESTIDS.selectOption`). The values are read from the rows the sheet rendered (`data-value`),
 * so the list is the page's, not a copy kept here.
 */
export async function selectRowsOf(trigger: Locator, sheet: Locator): Promise<Locator[]> {
  const field = await selectFieldOf(trigger);
  const values = await sheet.evaluate((element) =>
    Array.from(element.querySelectorAll<HTMLElement>('[role="option"]'), (row) => {
      const { value } = row.dataset;
      if (value === undefined) throw new Error('a pick sheet row must carry its value');
      return value;
    }),
  );
  return values.map((value) => trigger.page().getByTestId(TESTIDS.selectOption(field, value)));
}

/** The number of rows a drop-down offers, read from its open sheet. */
export async function selectOptionCount(trigger: Locator): Promise<number> {
  const sheet = await openSelectSheet(trigger);
  const count = (await selectRowsOf(trigger, sheet)).length;
  await closeSelectSheet(sheet);
  return count;
}

/** A row's box and its sheet's scrolling body's visible span, in viewport pixels. */
async function rowInSheet(
  row: Locator,
): Promise<{ top: number; bottom: number; height: number; viewTop: number; viewBottom: number }> {
  return row.evaluate((element) => {
    const scroller = element.closest('[data-sheet-scroller]');
    if (scroller === null) throw new Error('the row must sit in a sheet body');
    const box = element.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    return {
      top: box.top,
      bottom: box.bottom,
      height: box.height,
      viewTop: view.top,
      viewBottom: view.bottom,
    };
  });
}

/**
 * Asserts a fitted drop-down (`OptionSelect`, `LabeledSelect`) keeps one width whichever option is
 * picked and draws every label whole, with no ellipsis. Each row is picked from the sheet the
 * trigger opens. Leaves the last option picked.
 */
export async function expectSelectFitsEveryOption(trigger: Locator): Promise<void> {
  await expect(trigger).toBeVisible();
  await trigger.evaluate(async (element) => {
    await element.ownerDocument.fonts.ready;
  });
  const width = await laidOutWidth(trigger);
  expect(width, 'the drop-down must be laid out').toBeGreaterThan(0);
  const count = await selectOptionCount(trigger);
  expect(count, 'the drop-down must offer options').toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const sheet = await openSelectSheet(trigger);
    const row = (await selectRowsOf(trigger, sheet))[index];
    if (row === undefined) throw new Error(`the drop-down lost its row ${index}`);
    const label = (await row.innerText()).trim();
    await row.click();
    await expect(sheet).toBeHidden();
    const value = await selectValueOf(trigger);
    await expect(value).toHaveText(label);
    expect(await laidOutWidth(trigger)).toBe(width);
    await expectNoInlineOverflow(trigger);
    // The value is drawn whole, not cut to an ellipsis: the trigger fits its widest label.
    await expectNoInlineOverflow(value);
    await expectChevronClearOfValue(trigger, value);
  }
}

/** Select.css `span.select-trigger` gap: tokens.css `--space-tight`. */
const SELECT_CHEVRON_GAP_PX = 4;

/** The chevron keeps the trigger's gap from the shown value, even when it is the widest label. */
async function expectChevronClearOfValue(trigger: Locator, value: Locator): Promise<void> {
  const valueBox = await value.boundingBox();
  const chevronBox = await trigger
    .page()
    .getByTestId(TESTIDS.selectChevron(await selectFieldOf(trigger)))
    .boundingBox();
  if (valueBox === null || chevronBox === null) {
    throw new Error('the drop-down value and chevron must be laid out');
  }
  // Boxes are fractional (layout units); half a pixel absorbs their rounding, not a narrower gap.
  expect(chevronBox.x - (valueBox.x + valueBox.width)).toBeGreaterThanOrEqual(
    SELECT_CHEVRON_GAP_PX - 0.5,
  );
}

/**
 * Creates a toolbox room and opens its settings' identity setup (the pushed step), with identities
 * on. Returns once the step shows with its back key focused.
 */
export async function openToolboxIdentitySetup(page: Page): Promise<void> {
  // Party tools open from their own home card, not the game picker (HomePage.test precedent).
  await page.getByTestId(TESTIDS.homeCreateOption('toolbox')).click();
  await page.getByTestId(TESTIDS.gameConfigSubmit('toolbox')).click();
  const room = new RoomPage(page);
  await room.waitForReady('created');
  await room.openSettings();
  await page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identity')).check();
  await page.getByTestId(TESTIDS.gameConfigField('toolbox', 'identityConfig')).click();
  await expect(page.getByTestId(TESTIDS.panelSubpageBack)).toBeFocused();
  await expect(page.getByTestId(TESTIDS.gameConfigSubmit('toolbox-identity'))).toHaveText('完成');
}

/**
 * Opens the identity setup and adds identities up to the most a toolbox allows, the last one
 * given a name of the longest length. Returns the identity drop-down's trigger, the last identity
 * picked.
 */
export async function fillToolboxIdentitiesToMax(page: Page): Promise<Locator> {
  await openToolboxIdentitySetup(page);
  const identities = page.getByTestId(TESTIDS.toolboxIdentitySelect);
  for (let added = 1; added <= TOOLBOX_IDENTITY_MAX_ADDED; added += 1) {
    await page.getByTestId(TESTIDS.toolboxIdentityAddButton).click();
    // A new identity is picked at once and, unnamed, shows as「身份 n」(toolboxIdentityDraft).
    await expect(await selectValueOf(identities)).toHaveText(`身份 ${added + 1}`);
  }
  await page.getByTestId(TESTIDS.toolboxIdentityNameField).fill(LONGEST_TOOLBOX_IDENTITY_NAME);
  await expect(await selectValueOf(identities)).toHaveText(LONGEST_TOOLBOX_IDENTITY_NAME);
  return identities;
}

/**
 * Asserts a long drop-down's sheet opens on its picked row: a middle row (the 15th) sits at the
 * centre of the sheet's scrolling body, within half a row; the last row (picked on return) is
 * wholly in view, as the body can only scroll to its end. Leaves the sheet open on the last row.
 */
export async function expectSheetOpensOnPicked(trigger: Locator): Promise<void> {
  const middle = 14;
  let sheet = await openSelectSheet(trigger);
  const rows = await selectRowsOf(trigger, sheet);
  const middleRow = rows[middle];
  const lastRow = rows.at(-1);
  if (middleRow === undefined || lastRow === undefined) {
    throw new Error('the sheet must list more than 15 rows');
  }
  await middleRow.click();
  await expect(sheet).toBeHidden();
  sheet = await openSelectSheet(trigger);
  const centred = await rowInSheet(middleRow);
  expect(
    Math.abs((centred.top + centred.bottom) / 2 - (centred.viewTop + centred.viewBottom) / 2),
    'the picked row opens at the centre of the sheet',
  ).toBeLessThanOrEqual(centred.height / 2);
  await lastRow.click();
  await expect(sheet).toBeHidden();
  sheet = await openSelectSheet(trigger);
  const last = await rowInSheet(lastRow);
  expect(last.top, 'the last row opens wholly in view').toBeGreaterThanOrEqual(last.viewTop);
  expect(last.bottom).toBeLessThanOrEqual(last.viewBottom);
}
