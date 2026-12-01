import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { expect, type Locator, type Page, test } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  clickNightButton,
  clickSeatAndConfirm,
  dismissPrompt,
  driveWolfVote,
  findAllRolePageIndices,
  findRolePageIndex,
  viewLastNightInfo,
  waitForNightEnd,
  waitForRoleTurn,
} from '../helpers/night-driver';
import { withSetup } from '../helpers/night-setup';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { RoomPage } from '../pages/RoomPage';

/**
 * Werewolf Night E2E — Special roles: redirect, disguise & curse.
 *
 * - EclipseWolfQueen banish shelter redirects seer checks and witch
 *   poison onto the caster
 * - HiddenWolf reveals as Good to the seer; Crow curses a target or
 *   skips the curse and the night completes
 *
 * Formerly night-roles-eclipse-wolf-queen.spec.ts and
 * night-roles-hidden-wolf-crow.spec.ts.
 */

test.setTimeout(180_000);

/**
 * The crow's announcement key in the host's action zone. A night that left announcements lists
 * each of them beside the death key; the keys unlock once the night-end narration has finished.
 */
async function curseAnnouncement(hostPage: Page): Promise<Locator> {
  const curse = new RoomPage(hostPage).actionZone.getByTestId(
    TESTIDS.werewolfAnnouncementButton('crow'),
  );
  await expect(curse).toBeEnabled({ timeout: 30_000 });
  return curse;
}
/**
 * Night Roles E2E - EclipseWolfQueen (Eclipse Wolf Queen) shelter redirect coverage.
 *
 * Tests eclipseWolfQueen's core mechanic:
 * - Banish a player -> seer check redirects to caster (reveals Good)
 * - Skip banish -> normal night flow (seer sees Wolf)
 * - Banish a player -> witch poison redirects to caster (witch dies)
 *
 * Template: 4p custom (eclipseWolfQueen + wolf + seer/witch + villager)
 * Covers UI assertions on seer reveal text and death outcomes.
 */

test.describe('Werewolf Night — Special Roles: Eclipse Wolf Queen Redirect', () => {
  // --------------------------------------------------------------------------
  // eclipseWolfQueen banishes wolf, seer checks banished wolf -> Good (redirect)
  // --------------------------------------------------------------------------
  test('eclipseWolfQueen banishes wolf, seer checks banished target → redirect reveals 好人', async ({
    browser,
  }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['seer'],
            wolfRoles: ['eclipseWolfQueen'],
          }),
      },
      async ({ pages, roleMap }) => {
        const ewqIdx = findRolePageIndex(roleMap, '蚀时狼妃');
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const seerIdx = findRolePageIndex(roleMap, '预言家');
        const villagerIdx = findRolePageIndex(roleMap, '平民');
        expect(ewqIdx).not.toBe(-1);
        expect(wolfIdx).not.toBe(-1);
        expect(seerIdx).not.toBe(-1);
        expect(villagerIdx).not.toBe(-1);

        const wolfSeat = roleMap.get(wolfIdx)!.seat;
        const villagerSeat = roleMap.get(villagerIdx)!.seat;

        await test.step('eclipseWolfQueen banishes the regular wolf', async () => {
          await test.step('EclipseWolfQueen turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'eclipseWolfQueenShelter', pages));
          await clickSeatAndConfirm(pages[ewqIdx]!, wolfSeat);
        });

        await test.step('wolves kill villager', async () => {
          await test.step('Wolf vote turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'wolfKill', pages));
          await driveWolfVote(pages, [ewqIdx, wolfIdx], villagerSeat);
        });

        await test.step('seer checks banished wolf → redirect reveals 好人', async () => {
          await test.step('Seer turn should be detected', () =>
            waitForRoleTurn(pages[seerIdx]!, 'seerCheck', pages));
          await clickSeatAndConfirm(pages[seerIdx]!, wolfSeat);

          // Redirect: seer checked the banished wolf, but the check is
          // redirected to the seer themselves -> reveal should show Good
          const revealText = await readPromptText(pages[seerIdx]!);
          expect(revealText).toContain('好人');
          await dismissPrompt(pages[seerIdx]!);
        });

        await test.step('night ends', async () => {
          await test.step('Night should end', () => waitForNightEnd(pages));
        });
      },
    );
  });

  // --------------------------------------------------------------------------
  // eclipseWolfQueen skips -> seer checks wolf -> Wolf (no redirect)
  // --------------------------------------------------------------------------
  test('eclipseWolfQueen skips → seer checks wolf → reveals 狼人', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['seer'],
            wolfRoles: ['eclipseWolfQueen'],
          }),
      },
      async ({ pages, roleMap }) => {
        const ewqIdx = findRolePageIndex(roleMap, '蚀时狼妃');
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const seerIdx = findRolePageIndex(roleMap, '预言家');
        const villagerIdx = findRolePageIndex(roleMap, '平民');
        expect(ewqIdx).not.toBe(-1);
        expect(wolfIdx).not.toBe(-1);
        expect(seerIdx).not.toBe(-1);
        expect(villagerIdx).not.toBe(-1);

        const wolfSeat = roleMap.get(wolfIdx)!.seat;
        const villagerSeat = roleMap.get(villagerIdx)!.seat;

        await test.step('eclipseWolfQueen skips banish', async () => {
          await test.step('EclipseWolfQueen turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'eclipseWolfQueenShelter', pages));
          await dismissPrompt(pages[ewqIdx]!);
          await clickNightButton(pages[ewqIdx]!, 'skip', '不用技能');
          // Confirm skip if alert appears
          await dismissPrompt(pages[ewqIdx]!);
        });

        await test.step('wolves kill villager', async () => {
          await test.step('Wolf vote turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'wolfKill', pages));
          await driveWolfVote(pages, [ewqIdx, wolfIdx], villagerSeat);
        });

        await test.step('seer checks wolf → reveals 狼人 (no redirect)', async () => {
          await test.step('Seer turn should be detected', () =>
            waitForRoleTurn(pages[seerIdx]!, 'seerCheck', pages));
          await clickSeatAndConfirm(pages[seerIdx]!, wolfSeat);

          // No redirect active -> checking wolf shows Wolf
          const revealText = await readPromptText(pages[seerIdx]!);
          expect(revealText).toContain('狼人');
          await dismissPrompt(pages[seerIdx]!);
        });

        await test.step('night ends with death', async () => {
          await test.step('Night should end', () => waitForNightEnd(pages));

          // Villager was killed -> should not be peaceful night
          const alertText = await viewLastNightInfo(pages[0]!);
          expect(alertText).not.toContain('平安夜');
        });
      },
    );
  });

  // --------------------------------------------------------------------------
  // eclipseWolfQueen banishes villager, witch poisons banished -> poison bounces to witch
  // --------------------------------------------------------------------------
  test('eclipseWolfQueen banishes villager, witch poisons banished target → witch dies', async ({
    browser,
  }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['witch'],
            wolfRoles: ['eclipseWolfQueen'],
          }),
      },
      async ({ pages, roleMap }) => {
        const ewqIdx = findRolePageIndex(roleMap, '蚀时狼妃');
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const witchIdx = findRolePageIndex(roleMap, '女巫');
        const villagerIdx = findRolePageIndex(roleMap, '平民');
        expect(ewqIdx).not.toBe(-1);
        expect(wolfIdx).not.toBe(-1);
        expect(witchIdx).not.toBe(-1);
        expect(villagerIdx).not.toBe(-1);

        const villagerSeat = roleMap.get(villagerIdx)!.seat;
        const wolfSeat = roleMap.get(wolfIdx)!.seat;
        const witchSeat = roleMap.get(witchIdx)!.seat;

        await test.step('eclipseWolfQueen banishes the villager', async () => {
          await test.step('EclipseWolfQueen turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'eclipseWolfQueenShelter', pages));
          await clickSeatAndConfirm(pages[ewqIdx]!, villagerSeat);
        });

        await test.step('wolves self-knife', async () => {
          await test.step('Wolf vote turn should be detected', () =>
            waitForRoleTurn(pages[ewqIdx]!, 'wolfKill', pages));
          await driveWolfVote(pages, [ewqIdx, wolfIdx], wolfSeat);
        });

        await test.step('witch poisons banished villager → redirects to witch', async () => {
          await test.step('Witch turn should be detected', () =>
            waitForRoleTurn(pages[witchIdx]!, 'witchAction', pages));

          // Dismiss the witch info alert, then poison the banished villager
          await dismissPrompt(pages[witchIdx]!);
          await clickSeatAndConfirm(pages[witchIdx]!, villagerSeat);
        });

        await test.step('night ends — wolf dies (self-knife), witch dies (redirected poison)', async () => {
          await test.step('Night should end', () => waitForNightEnd(pages));

          const alertText = await viewLastNightInfo(pages[0]!);
          // Should NOT be peaceful night — wolf + witch die
          expect(alertText).not.toContain('平安夜');
          // Assert specific seats died
          const wolfSeatDisplay = formatSeat(wolfSeat);
          const witchSeatDisplay = formatSeat(witchSeat);
          expect(alertText, `Wolf seat ${wolfSeatDisplay} should be in death list`).toContain(
            wolfSeatDisplay,
          );
          expect(alertText, `Witch seat ${witchSeatDisplay} should be in death list`).toContain(
            witchSeatDisplay,
          );
        });
      },
    );
  });
});

/**
 * Night Roles E2E — HiddenWolf + Crow coverage.
 *
 * Night step order: crowCurse -> wolfKill -> hiddenWolfReveal -> seerCheck
 *
 * Tests:
 * - Seer checks hiddenWolf -> reveals good (core mechanic)
 * - Crow curse action completes successfully
 * - Crow skips curse via "skip skill"
 */

test.describe('Werewolf Night — Special Roles: Hidden Wolf & Crow', () => {
  // --------------------------------------------------------------------------
  // Seer checks hiddenWolf -> good
  // Night order for this config: wolfKill -> hiddenWolfReveal -> seerCheck
  // --------------------------------------------------------------------------
  test('seer checks hiddenWolf → reveal shows 好人', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['seer'],
            wolfRoles: ['hiddenWolf'],
          }),
      },
      async ({ pages, roleMap }) => {
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const seerIdx = findRolePageIndex(roleMap, '预言家');
        const hiddenWolfIdx = findRolePageIndex(roleMap, '隐狼');
        expect(wolfIdx).not.toBe(-1);
        expect(seerIdx).not.toBe(-1);
        expect(hiddenWolfIdx).not.toBe(-1);

        // Step 1: Wolf kill (wolfKill step)
        const villagerIdx = findRolePageIndex(roleMap, '平民');
        await waitForRoleTurn(pages[wolfIdx]!, 'wolfKill', pages);
        const killTarget = villagerIdx !== -1 ? roleMap.get(villagerIdx)!.seat : 0;
        await driveWolfVote(pages, [wolfIdx], killTarget);

        // Step 2: HiddenWolf confirm (hiddenWolfReveal step)
        // Confirm steps show an initial prompt alert → dismiss → then bottom button appears
        await test.step('HiddenWolf turn should be detected', () =>
          waitForRoleTurn(pages[hiddenWolfIdx]!, 'hiddenWolfReveal', pages));

        // Dismiss the initial "隐狼行动" prompt alert
        await dismissPrompt(pages[hiddenWolfIdx]!);

        // Click "查看同伴" bottom button
        await clickNightButton(pages[hiddenWolfIdx]!, 'confirm', '查看狼同伴', {
          revealPrivateStatus: true,
        });

        // Read the reveal — should show wolf teammate seat numbers (1-indexed display)
        const hwReveal = await readPromptText(pages[hiddenWolfIdx]!);
        const wolfSeat = roleMap.get(wolfIdx)!.seat;
        expect(hwReveal).toContain(`${wolfSeat + 1}号`);
        await dismissPrompt(pages[hiddenWolfIdx]!);

        // Step 3: Seer check (seerCheck step)
        await test.step('Seer turn should be detected', () =>
          waitForRoleTurn(pages[seerIdx]!, 'seerCheck', pages));

        // Seer checks the hiddenWolf → should reveal Good
        const checkSeat = roleMap.get(hiddenWolfIdx)!.seat;
        await clickSeatAndConfirm(pages[seerIdx]!, checkSeat);

        // Read reveal — hiddenWolf should show as Good
        const revealText = await readPromptText(pages[seerIdx]!);
        expect(revealText).toContain(`${checkSeat + 1}号`);
        expect(revealText).toContain('好人');
        await dismissPrompt(pages[seerIdx]!);

        // Finish night
        await waitForNightEnd(pages, 90_000);
      },
    );
  });

  // --------------------------------------------------------------------------
  // Crow curses a player successfully
  // Night order: crowCurse -> wolfKill (crow acts BEFORE wolf)
  // --------------------------------------------------------------------------
  test('crow curses a target -> action completes', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 2,
            goodRoles: ['crow'],
          }),
      },
      async ({ pages, roleMap }) => {
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const crowIdx = findRolePageIndex(roleMap, '乌鸦');
        expect(wolfIdx).not.toBe(-1);
        expect(crowIdx).not.toBe(-1);

        const villagerIndices = findAllRolePageIndices(roleMap, '平民');

        // Step 1: Crow curse (crowCurse step — BEFORE wolfKill)
        await test.step('Crow turn should be detected', () =>
          waitForRoleTurn(pages[crowIdx]!, 'crowCurse', pages));

        // Crow curses a villager
        const curseTarget = roleMap.get(villagerIndices[0]!)!.seat;
        await clickSeatAndConfirm(pages[crowIdx]!, curseTarget);

        // Step 2: Wolf kill (wolfKill step)
        await waitForRoleTurn(pages[wolfIdx]!, 'wolfKill', pages);
        const killTarget = roleMap.get(villagerIndices[1]!)!.seat;
        await driveWolfVote(pages, [wolfIdx], killTarget);

        // Finish night
        await waitForNightEnd(pages, 90_000);

        await test.step('Host can inspect the curse before confirming the death announcement', async () => {
          const hostPage = pages[0]!;
          await dismissPrompt(hostPage);
          const roomPage = new RoomPage(hostPage);
          const curse = await curseAnnouncement(hostPage);
          await expect(await roomPage.roomAction(TESTIDS.shareReviewButton)).toBeDisabled();
          await roomPage.closeMenu();
          await expect(curse).toContainText('放逐投票时公布');
          await expect(curse).not.toContainText(formatSeat(curseTarget));
          await curse.click();
          await pressPromptButton(hostPage, {
            title: '查看乌鸦信息？',
            buttonIndex: 0,
            buttonLabel: '取消',
          });
          await curse.click();
          await pressPromptButton(hostPage, {
            title: '查看乌鸦信息？',
            buttonIndex: 1,
            buttonLabel: '查看',
          });
          expect(await readPromptText(hostPage, 10_000, '乌鸦信息')).toContain(
            `${formatSeat(curseTarget)}被诅咒`,
          );
          await dismissPrompt(hostPage);
          await expect(await roomPage.roomAction(TESTIDS.shareReviewButton)).toBeDisabled();
          await roomPage.closeMenu();

          expect(await viewLastNightInfo(hostPage)).toContain(formatSeat(killTarget));
          await dismissPrompt(hostPage);
          await expect(await roomPage.roomAction(TESTIDS.shareReviewButton)).toBeEnabled();
          await roomPage.closeMenu();
        });
      },
    );
  });

  // --------------------------------------------------------------------------
  // Crow skips curse -> night completes normally
  // Night order: crowCurse -> wolfKill (crow acts BEFORE wolf)
  // --------------------------------------------------------------------------
  test('crow skips curse via 不用技能 → night completes', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 3,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['crow'],
          }),
      },
      async ({ pages, roleMap }) => {
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        const crowIdx = findRolePageIndex(roleMap, '乌鸦');
        expect(wolfIdx).not.toBe(-1);
        expect(crowIdx).not.toBe(-1);

        // Step 1: Crow skip (crowCurse step — BEFORE wolfKill)
        await test.step('Crow turn should be detected', () =>
          waitForRoleTurn(pages[crowIdx]!, 'crowCurse', pages));

        // Dismiss initial prompt alert, then skip
        await dismissPrompt(pages[crowIdx]!);
        await clickNightButton(pages[crowIdx]!, 'skip', '不用技能');

        // Confirm skip if alert appears
        await dismissPrompt(pages[crowIdx]!);

        // Step 2: Wolf kill (wolfKill step)
        const villagerIdx = findRolePageIndex(roleMap, '平民');
        await waitForRoleTurn(pages[wolfIdx]!, 'wolfKill', pages);
        const killTarget = villagerIdx !== -1 ? roleMap.get(villagerIdx)!.seat : 0;
        await driveWolfVote(pages, [wolfIdx], killTarget);

        // Finish night
        await waitForNightEnd(pages, 90_000);

        await test.step('Host sees an empty curse announcement', async () => {
          const hostPage = pages[0]!;
          await dismissPrompt(hostPage);
          await (await curseAnnouncement(hostPage)).click();
          await pressPromptButton(hostPage, {
            title: '查看乌鸦信息？',
            buttonIndex: 1,
            buttonLabel: '查看',
          });
          expect(await readPromptText(hostPage, 10_000, '乌鸦信息')).toContain('昨夜没有诅咒');
          await dismissPrompt(hostPage);
        });
      },
    );
  });
});
