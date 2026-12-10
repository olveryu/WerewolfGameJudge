import { expect, test } from '@playwright/test';

import {
  clickNightButton,
  clickSeatAndConfirm,
  driveWolfDisabledEmptyVote,
  driveWolfVote,
  expectUnavailableNightAction,
  findAllRolePageIndices,
  findRolePageIndex,
  viewLastNightInfo,
  waitForNightEnd,
  waitForRoleTurn,
} from '../helpers/night-driver';
import { withSetup } from '../helpers/night-setup';
import { confirmPrompt, expectNoPrompt } from '../helpers/prompts';

// TEMPORARY reproduction (do not merge): fails only on the first run attempt.
test('repro: stale failure bundle on re-run', () => {
  expect(process.env.GITHUB_RUN_ATTEMPT).not.toBe('1');
});

/**
 * Night Roles E2E — Block / Skip effect coverage.
 *
 * Tests roles that block, disable, or skip actions:
 * - Nightmare blocks guard / seer / witch / wolf / dreamcatcher
 * - Magician swap (basic flow)
 * - Slacker idol choice
 * - Seer & guard voluntary skip (skip ability)
 *
 * Covers UI assertions on blocked prompts, peaceful night / death outcomes.
 * Does not modify game state directly or import services/models.
 */

test.setTimeout(180_000);

// ============================================================================
// Tests
// ============================================================================

test.describe('Werewolf Night — Block', () => {
  // --------------------------------------------------------------------------
  // Nightmare blocks guard → wolf kill succeeds
  // --------------------------------------------------------------------------
  test('nightmare blocks guard → wolf kill succeeds', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 0,
            villagers: 2,
            goodRoles: ['guard'],
            wolfRoles: ['nightmare'],
          }),
      },
      async ({ pages, roleMap }) => {
        const nightmareIdx = findRolePageIndex(roleMap, '噩梦之影');
        const guardIdx = findRolePageIndex(roleMap, '守卫');
        expect(nightmareIdx).not.toBe(-1);
        expect(guardIdx).not.toBe(-1);

        const guardSeat = roleMap.get(guardIdx)!.seat;

        // Find a villager seat for wolf kill target
        const villagerEntry = [...roleMap.entries()].find(
          ([, info]) => info.displayName === '平民',
        );
        const killSeat = villagerEntry ? villagerEntry[1].seat : 0;

        // Wait for nightmare's turn
        await test.step('Nightmare turn should be detected', () =>
          waitForRoleTurn(pages[nightmareIdx]!, 'nightmareBlock', pages));

        // Block the guard
        await clickSeatAndConfirm(pages[nightmareIdx]!, guardSeat);

        // Guard's turn — should see blocked message or skip
        // (nightmare blocks skip guard's action automatically)

        // Wolf (nightmare is a wolf) kills target
        await waitForRoleTurn(pages[nightmareIdx]!, 'wolfKill', pages);
        await driveWolfVote(pages, [nightmareIdx], killSeat);

        // Night should end with death (guard was blocked)
        await waitForNightEnd(pages);

        const nightInfo = await viewLastNightInfo(pages[0]!);
        expect(nightInfo, 'Should NOT be 平安夜 (guard was blocked)').not.toContain('平安夜');
      },
    );
  });

  // --------------------------------------------------------------------------
  // Nightmare blocks seer → seer sees blocked prompt
  // --------------------------------------------------------------------------
  test('nightmare blocks seer → seer sees blocked prompt', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['seer'],
            wolfRoles: ['nightmare'],
          }),
      },
      async ({ pages, roleMap }) => {
        const nightmareIdx = findRolePageIndex(roleMap, '噩梦之影');
        const seerIdx = findRolePageIndex(roleMap, '预言家');
        expect(nightmareIdx).not.toBe(-1);
        expect(seerIdx).not.toBe(-1);

        const seerSeat = roleMap.get(seerIdx)!.seat;

        // Nightmare blocks seer
        await waitForRoleTurn(pages[nightmareIdx]!, 'nightmareBlock', pages);
        await clickSeatAndConfirm(pages[nightmareIdx]!, seerSeat);

        // Wolf kill — nightmare + generic wolf are both wolf faction
        const allWolfIndices = [...findAllRolePageIndices(roleMap, '狼人'), nightmareIdx].filter(
          (v, i, a) => a.indexOf(v) === i,
        );

        const killTarget = [...roleMap.entries()].find(([, info]) => info.displayName === '平民');
        await waitForRoleTurn(pages[allWolfIndices[0]!]!, 'wolfKill', pages);
        await driveWolfVote(pages, allWolfIndices, killTarget ? killTarget[1].seat : 0);

        // Wait for seer's blocked turn and inspect the inline status.
        await test.step('Seer should see blocked prompt', () =>
          waitForRoleTurn(pages[seerIdx]!, 'seerCheck', pages));

        // Verify blocked text
        await expectUnavailableNightAction(
          pages[seerIdx]!,
          'seerCheck',
          '被噩梦之影恐惧，本夜无法使用技能',
        );
        await expectNoPrompt(pages[seerIdx]!);

        // Finish night
        await waitForNightEnd(pages);
      },
    );
  });

  // --------------------------------------------------------------------------
  // Nightmare blocks witch → witch sees blocked prompt
  // --------------------------------------------------------------------------
  test('nightmare blocks witch → witch sees blocked prompt', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['witch'],
            wolfRoles: ['nightmare'],
          }),
      },
      async ({ pages, roleMap }) => {
        const nightmareIdx = findRolePageIndex(roleMap, '噩梦之影');
        const witchIdx = findRolePageIndex(roleMap, '女巫');
        expect(nightmareIdx).not.toBe(-1);
        expect(witchIdx).not.toBe(-1);

        const witchSeat = roleMap.get(witchIdx)!.seat;

        // Nightmare blocks witch
        await waitForRoleTurn(pages[nightmareIdx]!, 'nightmareBlock', pages);
        await clickSeatAndConfirm(pages[nightmareIdx]!, witchSeat);

        // Wolf kill
        const allWolfIndices = [...findAllRolePageIndices(roleMap, '狼人'), nightmareIdx].filter(
          (v, i, a) => a.indexOf(v) === i,
        );

        const killTarget = [...roleMap.entries()].find(([, info]) => info.displayName === '平民');
        await waitForRoleTurn(pages[allWolfIndices[0]!]!, 'wolfKill', pages);
        await driveWolfVote(pages, allWolfIndices, killTarget ? killTarget[1].seat : 0);

        // Wait for witch's blocked turn
        await test.step('Witch should see blocked prompt', () =>
          waitForRoleTurn(pages[witchIdx]!, 'witchAction', pages));

        // Verify blocked text
        await expectUnavailableNightAction(
          pages[witchIdx]!,
          'poison',
          '被噩梦之影恐惧，本夜无法使用技能',
        );
        await expectNoPrompt(pages[witchIdx]!);

        // Finish night — villager dies (witch couldn't save)
        await waitForNightEnd(pages);
      },
    );
  });

  // --------------------------------------------------------------------------
  // Nightmare blocks wolf → peaceful night (wolfKillDisabled)
  // --------------------------------------------------------------------------
  test('nightmare blocks wolf → 平安夜 (wolfKillDisabled)', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 3,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            wolfRoles: ['nightmare'],
          }),
      },
      async ({ pages, roleMap }) => {
        const nightmareIdx = findRolePageIndex(roleMap, '噩梦之影');
        const wolfIdx = findRolePageIndex(roleMap, '狼人');
        expect(nightmareIdx).not.toBe(-1);
        expect(wolfIdx).not.toBe(-1);

        const wolfSeat = roleMap.get(wolfIdx)!.seat;

        // Nightmare blocks the generic wolf → wolfKillDisabled
        await waitForRoleTurn(pages[nightmareIdx]!, 'nightmareBlock', pages);
        await clickSeatAndConfirm(pages[nightmareIdx]!, wolfSeat);

        // Wolf vote step — all wolves should see blocked / disabled prompt
        const allWolfIndices = [...findAllRolePageIndices(roleMap, '狼人'), nightmareIdx].filter(
          (v, i, a) => a.indexOf(v) === i,
        );

        // Wait for wolf step on any wolf page — detect "无法袭击" or "封锁"
        await test.step('Wolves should see kill-disabled prompt', () =>
          waitForRoleTurn(pages[allWolfIndices[0]!]!, 'wolfKill', pages));

        // Kill-disabled empty vote: the shared driver clicks
        // "确认放弃袭击" for each wolf (see night-driver).
        await driveWolfDisabledEmptyVote(pages, allWolfIndices);

        // Night should end with peaceful night
        await waitForNightEnd(pages);

        const nightInfo = await viewLastNightInfo(pages[0]!);
        expect(nightInfo, 'Should be 平安夜 (wolf kill disabled)').toContain('平安夜');
      },
    );
  });

  // --------------------------------------------------------------------------
  // Nightmare blocks dreamcatcher → DC sees blocked prompt
  // --------------------------------------------------------------------------
  test('nightmare blocks dreamcatcher → dreamcatcher sees blocked prompt', async ({ browser }) => {
    await withSetup(
      browser,
      {
        playerCount: 4,
        configure: async (c) =>
          c.configureCustomTemplate({
            wolves: 1,
            villagers: 1,
            goodRoles: ['dreamcatcher'],
            wolfRoles: ['nightmare'],
          }),
      },
      async ({ pages, roleMap }) => {
        const nightmareIdx = findRolePageIndex(roleMap, '噩梦之影');
        const dcIdx = findRolePageIndex(roleMap, '摄梦人');
        expect(nightmareIdx).not.toBe(-1);
        expect(dcIdx).not.toBe(-1);

        const dcSeat = roleMap.get(dcIdx)!.seat;

        // Nightmare blocks dreamcatcher
        await waitForRoleTurn(pages[nightmareIdx]!, 'nightmareBlock', pages);
        await clickSeatAndConfirm(pages[nightmareIdx]!, dcSeat);

        // Dreamcatcher's step comes BEFORE wolf vote in night order.
        // Wait for DC to see blocked prompt before advancing wolf vote.
        await test.step('Dreamcatcher should see blocked prompt', () =>
          waitForRoleTurn(pages[dcIdx]!, 'dreamcatcherDream', pages));

        await expectUnavailableNightAction(
          pages[dcIdx]!,
          'dreamcatcherDream',
          '被噩梦之影恐惧，本夜无法使用技能',
        );
        await expectNoPrompt(pages[dcIdx]!);

        // Skip the blocked step on DC's page
        await clickNightButton(pages[dcIdx]!, 'skip', '不用技能');
        await confirmPrompt(pages[dcIdx]!, '不用技能？');

        // Wolf kill — nightmare is wolf faction
        const allWolfIndices = [...findAllRolePageIndices(roleMap, '狼人'), nightmareIdx].filter(
          (v, i, a) => a.indexOf(v) === i,
        );

        const killTarget = [...roleMap.entries()].find(([, info]) => info.displayName === '平民');
        await waitForRoleTurn(pages[allWolfIndices[0]!]!, 'wolfKill', pages);
        await driveWolfVote(pages, allWolfIndices, killTarget ? killTarget[1].seat : 0);

        // Finish night — villager dies (no dream protection)
        await waitForNightEnd(pages);
      },
    );
  });
});
