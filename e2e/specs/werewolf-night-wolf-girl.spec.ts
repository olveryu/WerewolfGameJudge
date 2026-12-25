import { TemplateCategory } from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect, test } from '../fixtures/app.fixture';
import {
  clickNightButton,
  clickSeatAndConfirm,
  confirmNightAction,
  driveGroupConfirmAck,
  driveWolfDisabledEmptyVote,
  findAllRolePageIndices,
  findRolePageIndex,
  readStepResult,
  skipAbility,
  STEP_SUBMIT,
  viewLastNightInfo,
  waitForGroupConfirmStep,
  waitForNightEnd,
  waitForRoleTurn,
} from '../helpers/night-driver';
import { withSetup } from '../helpers/night-setup';
import { expectNoPrompt, readOpenedPromptTitle, readPromptText } from '../helpers/prompts';
import { RoomPage } from '../pages/RoomPage';

/**
 * Night Roles E2E — Wolf Girl confession (狼女孩).
 *
 * Board: 狼女孩 preset (Special, 12 players: 4 villagers, 3 wolves,
 * wolfGirl, seer, poisoner, hunter, guard).
 * Night order: guardProtect -> wolfGirlConfess -> wolfKill ->
 * poisonerPoison -> hunterConfirm -> seerCheck -> wolfGirlConfessReveal.
 *
 * Verifies: the Wolf Girl sees her wolf teammates during the confess
 * step (wolf seats are not confessable, a civilian seat is), the wolf
 * vote runs empty under the poisoner override, the seer still reads a
 * confessed civilian as good, and the last-step reveal tells each
 * player only what their role entitles them to know — the confessed
 * civilian learns the Wolf Girl's seat, a confessed god learns only
 * that they were confessed, everyone else learns nothing.
 */

// Full 12-player night: setup alone (12 contexts, room creation,
// seat assignment, role viewing) takes ~2 minutes in CI, and the
// night itself runs seven steps with per-step audio plus a 12-page
// reveal. The 300s budget follows werewolf-night-flow, the other
// full-night spec; 180s is exhausted before the night can finish
// (run 41577067173: both tests killed at exactly 3.0m while still
// mid-night, step 4/7 in the failure snapshots).
test.setTimeout(300_000);

async function confirmConfession(page: Page, wolfSeat: number, targetSeat: number): Promise<void> {
  // The confession is the step's only seat action: the seats are live without pressing a key.
  const wolfTile = page.getByTestId(TESTIDS.seatTilePressable(wolfSeat));
  const targetTile = page.getByTestId(TESTIDS.seatTilePressable(targetSeat));

  await expect(targetTile).toHaveAttribute('aria-pressed', 'false');
  await expect(wolfTile).toBeDisabled();
  await expect(page.getByTestId(TESTIDS.seatSelectionReason(wolfSeat))).toHaveText(
    '不能选择狼人阵营的玩家',
  );
  await wolfTile.press('Enter');
  await expectNoPrompt(page);

  // No prompt was open before the pick (expectNoPrompt above), so the one now open is its own.
  await targetTile.click();
  await expect(targetTile).toHaveAttribute('aria-pressed', 'true');
  const title = await readOpenedPromptTitle(page);
  expect(await readPromptText(page, title)).toContain(formatSeat(targetSeat));
  await confirmNightAction(page, { title, command: STEP_SUBMIT });
}

async function driveGuardProtect(
  pages: Page[],
  guardPageIndex: number,
  protectSeat: number,
): Promise<void> {
  await test.step('Guard turn should become active', () =>
    waitForRoleTurn(pages[guardPageIndex]!, 'guardProtect', pages));
  await test.step('Guard should confirm protection', () =>
    clickSeatAndConfirm(pages[guardPageIndex]!, protectSeat));
}

async function drivePostConfessNight(
  pages: Page[],
  wolfPageIndices: number[],
  poisonerPageIndex: number,
  hunterPageIndex: number,
  seerPageIndex: number,
  seerCheckSeat: number,
): Promise<void> {
  await test.step('wolves confirm they cannot kill (poisoner override)', async () => {
    // waitForRoleTurn first: it advances the other pages past their
    // pending prompts and waits out the step's audio/prompt cycle, so
    // the confirm button is actually rendered when the driver looks
    // for it. The override renders "确认放弃袭击", not the plain
    // "放弃袭击" button driveWolfEmptyVote clicks.
    await test.step('Wolf turn should become active', () =>
      waitForRoleTurn(pages[wolfPageIndices[0]!]!, 'wolfKill', pages));
    await driveWolfDisabledEmptyVote(pages, wolfPageIndices);
  });

  await test.step('poisoner skips the poison', async () => {
    await test.step('Poisoner turn should become active', () =>
      waitForRoleTurn(pages[poisonerPageIndex]!, 'poisonerPoison', pages));
    await skipAbility(pages[poisonerPageIndex]!, 'poisonerPoison');
  });

  await test.step('hunter confirms shoot status', async () => {
    await test.step('Hunter turn should become active', () =>
      waitForRoleTurn(pages[hunterPageIndex]!, 'hunterConfirm', pages));
    // 查看技能状态 → 查看 only shows the view (no command); its 知道了 submits the step.
    await clickNightButton(pages[hunterPageIndex]!, 'confirm', '查看技能状态', {
      revealPrivateStatus: true,
    });
    const alertText = await readStepResult(pages[hunterPageIndex]!, '技能状态');
    expect(alertText).toMatch(/可以发动技能|不能发动技能/);
  });

  await test.step('seer checks the target and reads good', async () => {
    await test.step('Seer turn should become active', () =>
      waitForRoleTurn(pages[seerPageIndex]!, 'seerCheck', pages));
    await test.step('Seer should confirm the check', () =>
      clickSeatAndConfirm(pages[seerPageIndex]!, seerCheckSeat));
    const revealText = await readStepResult(pages[seerPageIndex]!, '查验结果');
    expect(revealText).toContain(formatSeat(seerCheckSeat));
    expect(revealText).toContain('好人');
  });
}

test.describe('Werewolf Night — Wolf Girl (狼女孩)', () => {
  test('confess civilian: pack visible in confess step, reveal discloses Wolf Girl seat only to the confessed civilian', async ({
    browser,
  }) => {
    await withSetup(
      browser,
      {
        playerCount: 12,
        configure: async (config) => config.selectTemplate('狼女孩', TemplateCategory.Special),
      },
      async ({ pages, roleMap }) => {
        const wolfGirlPageIndex = findRolePageIndex(roleMap, '狼女孩');
        const seerPageIndex = findRolePageIndex(roleMap, '预言家');
        const poisonerPageIndex = findRolePageIndex(roleMap, '毒师');
        const hunterPageIndex = findRolePageIndex(roleMap, '猎人');
        const guardPageIndex = findRolePageIndex(roleMap, '守卫');
        const wolfPageIndices = findAllRolePageIndices(roleMap, '狼人');
        const villagerPageIndices = findAllRolePageIndices(roleMap, '平民');

        expect(wolfGirlPageIndex).not.toBe(-1);
        expect(seerPageIndex).not.toBe(-1);
        expect(poisonerPageIndex).not.toBe(-1);
        expect(hunterPageIndex).not.toBe(-1);
        expect(guardPageIndex).not.toBe(-1);
        expect(wolfPageIndices).toHaveLength(3);
        expect(villagerPageIndices).toHaveLength(4);

        const wolfGirlSeat = roleMap.get(wolfGirlPageIndex)!.seat;
        const seerSeat = roleMap.get(seerPageIndex)!.seat;
        const confessTargetPageIndex = villagerPageIndices[0]!;
        const confessTargetSeat = roleMap.get(confessTargetPageIndex)!.seat;
        const wolfSeats = wolfPageIndices.map((index) => roleMap.get(index)!.seat);
        const votePageIndices = [...wolfPageIndices, wolfGirlPageIndex];

        await test.step('guard protects the seer', async () => {
          await driveGuardProtect(pages, guardPageIndex, seerSeat);
        });

        await test.step('wolf girl sees the pack and confesses a civilian', async () => {
          await test.step('Wolf Girl confess turn should become active', () =>
            waitForRoleTurn(pages[wolfGirlPageIndex]!, 'wolfGirlConfess', pages));

          // Confessing is the step's only seat action: the seats take it, and the zone names it.
          await new RoomPage(pages[wolfGirlPageIndex]!).expectSeatPickHint('点选座位表白');

          await test.step('Wolf Girl cannot select a wolf but can confirm a civilian', () =>
            confirmConfession(pages[wolfGirlPageIndex]!, wolfSeats[0]!, confessTargetSeat));
        });

        await drivePostConfessNight(
          pages,
          votePageIndices,
          poisonerPageIndex,
          hunterPageIndex,
          seerPageIndex,
          confessTargetSeat,
        );

        await test.step('every player acknowledges the confession reveal', async () => {
          await test.step('Confession reveal should become active last', () =>
            waitForGroupConfirmStep(pages, 'wolfGirlConfessReveal', '查看表白信息'));

          let disclosedSeatCount = 0;
          for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
            const player = roleMap.get(pageIndex);
            if (!player) throw new Error(`Missing captured role for page ${pageIndex}`);

            const message = await driveGroupConfirmAck(
              pages[pageIndex]!,
              '查看表白信息',
              '知道了',
              player.seat === confessTargetSeat ? [wolfGirlSeat] : [],
            );
            if (player.seat === confessTargetSeat) {
              expect(message).toContain('狼女孩是：');
              disclosedSeatCount++;
            } else {
              expect(message).not.toContain('狼女孩是：');
              expect(message).toContain('你未被表白');
            }
          }
          expect(disclosedSeatCount).toBe(1);
        });

        await test.step('night ends peacefully after all acknowledgements', async () => {
          await test.step('Night should end only after the final acknowledgements', () =>
            waitForNightEnd(pages));

          expect(await viewLastNightInfo(pages[0]!)).toContain('平安夜');
        });
      },
    );
  });

  test('confess god: reveal tells the god only that they were confessed, never the Wolf Girl seat', async ({
    browser,
  }) => {
    await withSetup(
      browser,
      {
        playerCount: 12,
        configure: async (config) => config.selectTemplate('狼女孩', TemplateCategory.Special),
      },
      async ({ pages, roleMap }) => {
        const wolfGirlPageIndex = findRolePageIndex(roleMap, '狼女孩');
        const seerPageIndex = findRolePageIndex(roleMap, '预言家');
        const poisonerPageIndex = findRolePageIndex(roleMap, '毒师');
        const hunterPageIndex = findRolePageIndex(roleMap, '猎人');
        const guardPageIndex = findRolePageIndex(roleMap, '守卫');
        const wolfPageIndices = findAllRolePageIndices(roleMap, '狼人');
        const villagerPageIndices = findAllRolePageIndices(roleMap, '平民');

        expect(wolfGirlPageIndex).not.toBe(-1);
        expect(seerPageIndex).not.toBe(-1);
        expect(poisonerPageIndex).not.toBe(-1);
        expect(hunterPageIndex).not.toBe(-1);
        expect(guardPageIndex).not.toBe(-1);
        expect(wolfPageIndices).toHaveLength(3);
        expect(villagerPageIndices).toHaveLength(4);

        const seerSeat = roleMap.get(seerPageIndex)!.seat;
        const villagerSeat = roleMap.get(villagerPageIndices[0]!)!.seat;
        const wolfSeats = wolfPageIndices.map((index) => roleMap.get(index)!.seat);
        const votePageIndices = [...wolfPageIndices, wolfGirlPageIndex];

        await test.step('guard protects a villager', async () => {
          await driveGuardProtect(pages, guardPageIndex, villagerSeat);
        });

        await test.step('wolf girl confesses the seer', async () => {
          await test.step('Wolf Girl confess turn should become active', () =>
            waitForRoleTurn(pages[wolfGirlPageIndex]!, 'wolfGirlConfess', pages));

          await test.step('Wolf Girl should confirm the confession', () =>
            confirmConfession(pages[wolfGirlPageIndex]!, wolfSeats[0]!, seerSeat));
        });

        await drivePostConfessNight(
          pages,
          votePageIndices,
          poisonerPageIndex,
          hunterPageIndex,
          seerPageIndex,
          villagerSeat,
        );

        await test.step('every player acknowledges the confession reveal', async () => {
          await test.step('Confession reveal should become active last', () =>
            waitForGroupConfirmStep(pages, 'wolfGirlConfessReveal', '查看表白信息'));

          for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
            const player = roleMap.get(pageIndex);
            if (!player) throw new Error(`Missing captured role for page ${pageIndex}`);

            const message = await driveGroupConfirmAck(
              pages[pageIndex]!,
              '查看表白信息',
              '知道了',
              [],
            );
            expect(message).not.toContain('狼女孩是：');
            if (player.seat === seerSeat) {
              expect(message).toContain('你被表白了');
            } else {
              expect(message).toContain('你未被表白');
            }
          }
        });

        await test.step('night ends peacefully after all acknowledgements', async () => {
          await test.step('Night should end only after the final acknowledgements', () =>
            waitForNightEnd(pages));

          expect(await viewLastNightInfo(pages[0]!)).toContain('平安夜');
        });
      },
    );
  });
});
