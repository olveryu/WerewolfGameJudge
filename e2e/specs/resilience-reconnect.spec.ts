import type { Page } from '@playwright/test';

import { closeAll, expect, test } from '../fixtures/app.fixture';
import {
  BACKGROUND_PAST_FAST_RESUME_MS,
  NIGHT_TIMEOUT_MS,
  RECONNECT_FLAP_HALF_CYCLE_MS,
  RECONNECT_OFFLINE_HOLD_MS,
} from '../helpers/budgets';
import { type GameSetupWithRolesResult, setupNPlayerGameWithRoles } from '../helpers/multi-player';
import {
  clickSeatAndConfirm,
  driveWolfVote,
  findRolePageIndex,
  viewLastNightInfo,
  waitForNightEnd,
  waitForRoleTurn,
} from '../helpers/night-driver';
import { dropRoomSockets, setOffline, setPageHidden } from '../helpers/resilience';
import { linkStatusBanner, waitForLinkLive } from '../helpers/waits';

/**
 * RoomLink resilience during the werewolf night.
 *
 * Every scenario injects one fault on one player, then proves the link returns to
 * live (the not-live banner disappears) and the night still completes: guard
 * protects, wolf votes, night ends, result is shown. The 3-player board
 * (wolf + villager + guard) keeps the night short; the guard is the first wake-up
 * role so faults land before or during its turn.
 *
 * Faults: offline (joiner / host), online/offline flapping, backgrounded past the
 * fast-resume window then foregrounded, and the server dropping every socket
 * (deploy simulation). The held durations are the test conditions themselves
 * (budgets.ts). No player sees another player's online state anymore; only each
 * player's own link banner shows: going offline drops the socket at once
 * (linkReducer `offline`) and any non-live link renders it (RoomStatusBars.tsx).
 */

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

/** Online/offline flaps; each online stretch stays under the link's stable-uptime floor. */
const FLAP_CYCLES = 5;

interface NightCast {
  readonly setup: GameSetupWithRolesResult;
  readonly pages: Page[];
  readonly guardIdx: number;
  readonly wolfIdx: number;
  readonly villagerIdx: number;
  /** A non-host page to fault (prefers the villager, who has no night turn). */
  readonly joinerIdx: number;
}

async function castNight(
  browser: Parameters<typeof setupNPlayerGameWithRoles>[0],
): Promise<NightCast> {
  const setup = await setupNPlayerGameWithRoles(browser, {
    playerCount: 3,
    configureTemplate: async (config) =>
      config.configureCustomTemplate({ wolves: 1, villagers: 1, goodRoles: ['guard'] }),
  });
  const { roleMap } = setup;
  const guardIdx = findRolePageIndex(roleMap, '守卫');
  const wolfIdx = findRolePageIndex(roleMap, '狼人');
  const villagerIdx = findRolePageIndex(roleMap, '平民');
  expect(guardIdx).not.toBe(-1);
  expect(wolfIdx).not.toBe(-1);
  expect(villagerIdx).not.toBe(-1);
  const joinerIdx = villagerIdx !== 0 ? villagerIdx : guardIdx !== 0 ? guardIdx : wolfIdx;
  return { setup, pages: setup.fixture.pages, guardIdx, wolfIdx, villagerIdx, joinerIdx };
}

/**
 * Guard protects the villager, wolf targets the villager → peaceful night. The three stages
 * share one night deadline (NIGHT_TIMEOUT_MS bounds a whole night), not one budget each.
 */
async function finishNight(cast: NightCast): Promise<void> {
  const { pages, guardIdx, wolfIdx, villagerIdx, setup } = cast;
  const villagerSeat = setup.roleMap.get(villagerIdx)!.seat;
  const nightDeadline = Date.now() + NIGHT_TIMEOUT_MS;
  const remainingNightMs = (): number => nightDeadline - Date.now();

  await test.step('guard protects villager', async () => {
    await waitForRoleTurn(pages[guardIdx]!, 'guardProtect', pages, remainingNightMs());
    await clickSeatAndConfirm(pages[guardIdx]!, villagerSeat);
  });
  await test.step('wolf votes villager', async () => {
    await waitForRoleTurn(pages[wolfIdx]!, 'wolfKill', pages, remainingNightMs());
    await driveWolfVote(pages, [wolfIdx], villagerSeat);
  });
  await test.step('night ends with a result', async () => {
    await waitForNightEnd(pages, remainingNightMs());
    const nightInfo = await viewLastNightInfo(pages[0]!);
    expect(nightInfo).toMatch(/^昨夜(平安夜|死亡)/);
  });
}

/** Hold one page offline for the scenario's duration and bring it back to live. */
async function holdOffline(page: Page): Promise<void> {
  await test.step('offline: the own not-live banner shows', async () => {
    await setOffline(page.context(), true);
    await expect(linkStatusBanner(page)).toBeVisible();
    await page.waitForTimeout(RECONNECT_OFFLINE_HOLD_MS);
  });
  await test.step('back online → live', async () => {
    await setOffline(page.context(), false);
    await waitForLinkLive(page);
  });
}

test.describe('RoomLink resilience during the night', () => {
  test('joiner offline: banner shows, link recovers, night completes', async ({ browser }) => {
    const cast = await castNight(browser);
    try {
      await holdOffline(cast.pages[cast.joinerIdx]!);
      await finishNight(cast);
    } finally {
      await closeAll(cast.setup.fixture);
    }
  });

  test('host offline: link recovers and the host completes the night', async ({ browser }) => {
    const cast = await castNight(browser);
    try {
      await holdOffline(cast.pages[0]!);
      await finishNight(cast);
    } finally {
      await closeAll(cast.setup.fixture);
    }
  });

  test('joiner flaps online/offline: backoff absorbs it and the link settles live', async ({
    browser,
  }) => {
    const cast = await castNight(browser);
    try {
      const page = cast.pages[cast.joinerIdx]!;
      for (let cycle = 0; cycle < FLAP_CYCLES; cycle += 1) {
        await setOffline(page.context(), true);
        await page.waitForTimeout(RECONNECT_FLAP_HALF_CYCLE_MS);
        await setOffline(page.context(), false);
        await page.waitForTimeout(RECONNECT_FLAP_HALF_CYCLE_MS);
      }
      await waitForLinkLive(page);
      await finishNight(cast);
    } finally {
      await closeAll(cast.setup.fixture);
    }
  });

  test('joiner backgrounded past fast resume then foregrounded: fresh socket, link live', async ({
    browser,
  }) => {
    const cast = await castNight(browser);
    try {
      const page = cast.pages[cast.joinerIdx]!;
      await test.step('hidden past the fast-resume window', async () => {
        await setPageHidden(page, true);
        await page.waitForTimeout(BACKGROUND_PAST_FAST_RESUME_MS);
      });
      await test.step('foreground → reconnect past the fast-resume window → live', async () => {
        await setPageHidden(page, false);
        await waitForLinkLive(page);
      });
      await finishNight(cast);
    } finally {
      await closeAll(cast.setup.fixture);
    }
  });

  test('server drops every socket (deploy): all players reconnect without a reload', async ({
    browser,
  }) => {
    const cast = await castNight(browser);
    try {
      const { pages, setup } = cast;

      await test.step('server closes all sockets with 1012 service restart', async () => {
        const closed = await dropRoomSockets(pages[0]!, setup.roomCode, {
          code: 1012,
          reason: 'service_restart',
        });
        expect(closed).toBe(pages.length);
      });
      await test.step('every page returns to live', async () => {
        await Promise.all(pages.map(waitForLinkLive));
      });
      await finishNight(cast);
    } finally {
      await closeAll(cast.setup.fixture);
    }
  });
});
