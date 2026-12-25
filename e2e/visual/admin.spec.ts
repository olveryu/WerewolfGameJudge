import { type Locator, type Page } from '@playwright/test';

import { ADMIN_PASSWORD_KEY } from '../../packages/web/src/config/storageKeys';
import {
  DELETED_ROOM_CODE,
  DIAGNOSED_CREATED_AT,
  DIAGNOSED_ROOM_CODE,
  DIAGNOSTICS_LOOKBACK_MS,
  diagnosticsPage,
} from '../../packages/web/src/mocks/adminMock/roomDiagnostics';
import {
  createMockRoomPlayers,
  createMockRooms,
} from '../../packages/web/src/mocks/adminMock/rooms';
import { prefixedStorageKey } from '../../packages/web/src/platform/storage/localStorage';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { FIRST_LOAD_TIMEOUT_MS } from '../helpers/budgets';
import { suppressVersionAnnouncement } from '../helpers/home';
import { gotoWithRetry } from '../helpers/ui';
import { expectPage, isFoldOpen, test } from './capture';

/**
 * The admin rooms directory and its diagnosis panel on the local admin mock's data
 * (mocks/adminMock): a seven-player room whose client log spans two pages, and a deleted code
 * whose look-up crosses two room instances while the server log times out. The admin API is
 * answered here, so the page clock is pinned for the read's `until` and the 更新于 time.
 */
const ADMIN_NOW = DIAGNOSED_CREATED_AT + 3 * 3_600_000;

const ADMIN_ROOM_PAGE_LIMIT = 50;

async function routeAdminApi(page: Page): Promise<string[]> {
  const listedRooms = createMockRooms(ADMIN_NOW);
  const listedPlayers = createMockRoomPlayers(ADMIN_NOW);
  const unexpected: string[] = [];
  await page.route(
    (url) => url.pathname.startsWith('/admin/'),
    async (route) => {
      const request = route.request();
      if (request.resourceType() === 'document') return route.fallback();
      const url = new URL(request.url());
      const [, , rooms, code, leaf] = url.pathname.split('/');
      if (url.pathname === '/admin/session') return route.fulfill({ status: 204 });
      if (url.pathname === '/admin/rooms') {
        return route.fulfill({
          json: {
            rooms: listedRooms.slice(0, ADMIN_ROOM_PAGE_LIMIT),
            total: listedRooms.length,
            page: 1,
            limit: ADMIN_ROOM_PAGE_LIMIT,
          },
        });
      }
      if (rooms === 'rooms' && code !== undefined && leaf === 'players') {
        return route.fulfill({ json: { players: listedPlayers[code] ?? [] } });
      }
      const source = url.searchParams.get('source');
      const until = url.searchParams.get('until');
      if (
        rooms === 'rooms' &&
        code !== undefined &&
        leaf === 'diagnostics' &&
        (source === 'client' || source === 'server') &&
        until !== null
      ) {
        const since = url.searchParams.get('since');
        return route.fulfill({
          json: diagnosticsPage({
            roomCode: code,
            roomId: url.searchParams.get('roomId'),
            source,
            from: since === null ? Date.parse(until) - DIAGNOSTICS_LOOKBACK_MS : Date.parse(since),
            to: Date.parse(until),
            cursor: url.searchParams.get('cursor'),
          }),
        });
      }
      unexpected.push(`${request.method()} ${url.pathname}${url.search}`);
      return route.fulfill({ status: 500, json: { error: 'unexpected admin request' } });
    },
  );
  return unexpected;
}

/** Signs in to the admin workspace (a stored credential) and waits for the rooms directory. */
async function openAdminRooms(page: Page): Promise<string[]> {
  await page.clock.setFixedTime(ADMIN_NOW);
  return loadAdminRooms(page);
}

/**
 * The rooms directory on the real clock. Under Playwright's fixed clock, WebKit with the iPhone
 * description delivers no ResizeObserver notification after a viewport change (a bare page
 * observing one div sees none), so a journey that resizes the window opens the page here; it
 * compares no time text.
 */
async function loadAdminRooms(page: Page): Promise<string[]> {
  const unexpected = await routeAdminApi(page);
  await page.addInitScript(([key, credential]) => window.localStorage.setItem(key, credential), [
    prefixedStorageKey(ADMIN_PASSWORD_KEY),
    'visual',
  ] as const);
  await suppressVersionAnnouncement(page);
  await gotoWithRetry(page, '/admin/rooms');
  await expect(page.getByTestId(TESTIDS.adminRoomDiagnose(DIAGNOSED_ROOM_CODE))).toBeVisible({
    timeout: FIRST_LOAD_TIMEOUT_MS,
  });
  return unexpected;
}

async function openRoomDiagnosis(page: Page): Promise<Locator> {
  await page.getByTestId(TESTIDS.adminRoomDiagnose(DIAGNOSED_ROOM_CODE)).click();
  const panel = page.getByTestId(TESTIDS.adminRoomDiagnosis);
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toBeVisible();
  // The player names come from a separate read: wait until they replace the id fallback.
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('林间听雨（房主）');
  await page.mouse.move(0, 0);
  return panel;
}

/** Expands room 1001's participants below its row and waits for their table. */
async function expandRoomParticipants(page: Page): Promise<void> {
  await page.getByTestId(TESTIDS.adminRoomToggle('1001')).click();
  await expect(page.getByTestId(TESTIDS.adminRoomDetail('1001'))).toContainText('纸飞机');
  await page.mouse.move(0, 0);
}

declare global {
  interface Window {
    reportWindowError(message: string): Promise<void>;
  }
}

/**
 * Records every window `error` event from the first script on. A ResizeObserver loop is reported
 * as a window `error` event without an error object; Chromium's `pageerror` leaves it out, so the
 * window's own event is the record. Uncaught exceptions also fail the test through
 * `failOnPageError`; console errors are not recorded here, since the local worker answers the
 * load-timing beacon with 500 on every screen (its `LOAD_TIMING` binding is undefined).
 */
async function recordWindowErrors(page: Page): Promise<string[]> {
  const errors: string[] = [];
  await page.exposeFunction('reportWindowError', (message: string) => {
    errors.push(message);
  });
  await page.addInitScript(() => {
    window.addEventListener('error', (event) => {
      void window.reportWindowError(event.message);
    });
  });
  return errors;
}

/** The expanded room's details cell span, and the header cells the table declares and draws. */
async function readDetailsSpan(
  page: Page,
  code: string,
): Promise<{ span: number; declared: number; drawn: number }> {
  return page.getByTestId(TESTIDS.adminRoomDetail(code)).evaluate((detail) => {
    const cell = detail.closest('td');
    const header = cell?.closest('table')?.tHead?.rows[0];
    if (cell == null || header === undefined) throw new Error('Details cell outside its table');
    const cells = [...header.cells];
    return {
      span: cell.colSpan,
      declared: cells.length,
      drawn: cells.filter((column) => getComputedStyle(column).display !== 'none').length,
    };
  });
}

/**
 * A room stays expanded while the window crosses the narrow table's breakpoints both ways (a turn
 * of the phone, a foldable opened and closed): its details cell keeps spanning exactly the drawn
 * columns, and the resize raises no error (a ResizeObserver loop shows up as one).
 */
async function expectExpandedRoomFollowsResize(page: Page): Promise<void> {
  const errors = await recordWindowErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const unexpected = await loadAdminRooms(page);
  await expandRoomParticipants(page);
  const wide = await readDetailsSpan(page, '1001');
  expect(wide.drawn, 'every column drawn in a wide window').toBe(wide.declared);
  expect(wide.span).toBe(wide.drawn);
  await page.setViewportSize({ width: 390, height: 664 });
  // The span follows a resize observer; headless WebKit can deliver its notification a second or
  // more after the resize.
  await expect
    .poll(async () => {
      const narrow = await readDetailsSpan(page, '1001');
      return narrow.drawn < narrow.declared && narrow.span === narrow.drawn;
    }, 'columns stepped aside and the span on the drawn ones')
    .toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect
    .poll(async () => {
      const back = await readDetailsSpan(page, '1001');
      return back.drawn === back.declared && back.span === back.drawn;
    }, 'every column back and the span over all of them')
    .toBe(true);
  expect(errors).toEqual([]);
  expect(unexpected).toEqual([]);
}

async function lookUpDeletedRoom(page: Page): Promise<void> {
  await page.getByTestId(TESTIDS.adminRoomLookupCode).fill(DELETED_ROOM_CODE);
  await page.getByTestId(TESTIDS.adminRoomLookupSubmit).click();
  await expect(page.getByTestId(TESTIDS.adminRoomTimelineSourceAlert)).toContainText(
    '服务端日志查询超时',
  );
  await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('另一个同号房间');
  await page.mouse.move(0, 0);
}

test.describe('Visual — admin rooms and diagnosis', () => {
  test('admin rooms directory', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expectPage(page, 'admin-rooms');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms directory, a room expanded', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expandRoomParticipants(page);
    await expectPage(page, 'admin-rooms-expanded');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms, a room expanded across window resizes', async ({ page }) => {
    await expectExpandedRoomFollowsResize(page);
  });

  test('admin room diagnosis: opened, a row expanded, anomalies only', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    const panel = await openRoomDiagnosis(page);
    await expect(panel).toHaveAccessibleName('房间诊断');
    await expect(panel).toContainText(`#${DIAGNOSED_ROOM_CODE}`);
    await expectPage(page, 'admin-room-diagnosis', { extent: 'viewport' });
    const anomaly = page.getByTestId(TESTIDS.adminRoomTimelineToggle('anomaly')).first();
    await anomaly.click();
    await expect.poll(() => isFoldOpen(anomaly)).toBe(true);
    await expect(page.getByTestId(TESTIDS.adminRoomTimeline)).toContainText('room.socket.closed');
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-expanded', { extent: 'viewport' });
    await page.getByTestId(TESTIDS.adminRoomTimelineAnomaliesOnly).click();
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineToggle('normal'))).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-anomalies', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });

  test('admin room diagnosis: a deleted code, then its older page', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await lookUpDeletedRoom(page);
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineMore)).toContainText('之前的还没读取');
    await expectPage(page, 'admin-room-diagnosis-deleted', { extent: 'viewport' });
    await page.getByTestId(TESTIDS.adminRoomTimelineLoadEarlier).click();
    await expect(page.getByTestId(TESTIDS.adminRoomTimelineMore)).toHaveCount(0);
    await page.mouse.move(0, 0);
    await expectPage(page, 'admin-room-diagnosis-deleted-earlier', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });
});

/** The sizes the admin rooms page and its panel are drawn at beside 390×844 (centred card under 840, side panel from 840). */
const ADMIN_VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 466, height: 600 },
  { width: 700, height: 900 },
  { width: 806, height: 540 },
  { width: 844, height: 390 },
  { width: 890, height: 580 },
  { width: 1024, height: 768 },
  { width: 1440, height: 900 },
] as const;

for (const viewport of ADMIN_VIEWPORTS) {
  const size = `${viewport.width}x${viewport.height}`;
  test.describe(`Visual — admin rooms, window ${size}`, { tag: '@viewports' }, () => {
    test.use({ viewport });
    test(`admin rooms and diagnosis at ${size}`, async ({ page }) => {
      const unexpected = await openAdminRooms(page);
      await expectPage(page, `admin-rooms__${size}`, { extent: 'viewport' });
      await openRoomDiagnosis(page);
      await expectPage(page, `admin-room-diagnosis__${size}`, { extent: 'viewport' });
      expect(unexpected).toEqual([]);
    });

    test(`admin rooms with a room expanded at ${size}`, async ({ page }) => {
      const unexpected = await openAdminRooms(page);
      await expandRoomParticipants(page);
      // A short window opens the details below its first screen: bring them into the shot.
      await page.getByTestId(TESTIDS.adminRoomDetail('1001')).scrollIntoViewIfNeeded();
      await page.mouse.move(0, 0);
      await expectPage(page, `admin-rooms-expanded__${size}`);
      expect(unexpected).toEqual([]);
    });
  });
}

test.describe('Visual — admin rooms, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('admin rooms and diagnosis, WebKit', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expectPage(page, 'admin-rooms-webkit-iphone', { extent: 'viewport' });
    await openRoomDiagnosis(page);
    await expectPage(page, 'admin-room-diagnosis-webkit-iphone', { extent: 'viewport' });
    expect(unexpected).toEqual([]);
  });

  test('admin rooms with a room expanded, WebKit', async ({ page }) => {
    const unexpected = await openAdminRooms(page);
    await expandRoomParticipants(page);
    await expectPage(page, 'admin-rooms-expanded-webkit-iphone');
    expect(unexpected).toEqual([]);
  });

  test('admin rooms, a room expanded across window resizes, WebKit', async ({ page }) => {
    await expectExpandedRoomFollowsResize(page);
  });
});
