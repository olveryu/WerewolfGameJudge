import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { ToolboxRoomPage } from '../pages/ToolboxRoomPage';

test('Toolbox keeps cups private and lets only the host reset shared identity deals', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 2);
  try {
    const [owner, guest] = fixture.pages;
    const host = new ToolboxRoomPage(owner);
    const member = new ToolboxRoomPage(guest!);
    const header = guest!.getByTestId(TESTIDS.roomHeader);
    await test.step('create both tools and auto-seat the joining member', async () => {
      await host.createWithCards();
      await member.joinAsMember(await host.getRoomCode());
      await member.expectRoomActionAbsent(TESTIDS.startGameButton);
    });
    await test.step('hold a die across rolls without changing the other cup', async () => {
      await host.clickRoomAction(TESTIDS.toolboxOpenDice);
      await host.rollAndLift();
      const first = host.dice.first();
      await expect(first).toHaveAccessibleName(/^第1颗骰子 [1-6]点$/);
      const face = await first.getAttribute('aria-label');
      await host.holdFirst();
      await host.rollAndLift();
      await expect(first).toHaveAccessibleName(face!);
      await expect(first).toHaveAttribute('aria-pressed', 'true');
      await member.clickRoomAction(TESTIDS.toolboxOpenDice);
      await expect(member.cup).toBeVisible();
      await expect(member.cup).toBeDisabled();
      await expect(member.dice).toHaveCount(0);
      await Promise.all(fixture.pages.map((page) => page.keyboard.press('Escape')));
    });
    await test.step('deal complementary private cards and restore the same hand on reload', async () => {
      await host.deal();
      await expect(header).toHaveAttribute('data-phase', 'active', {
        timeout: BROADCAST_SETTLE_MS,
      });
      await member.expectRoomActionAbsent(TESTIDS.toolboxEndIdentity);
      const cards = await Promise.all([host.openHand(), member.openHand()]);
      expect(cards.slice().sort()).toEqual(['水手', '船长']);
      await owner.keyboard.press('Escape');
      await guest!.reload();
      await member.waitForReady('other');
      expect(await member.openHand()).toBe(cards[1]);
      await guest!.keyboard.press('Escape');
    });
    await test.step('clear both hands and start a fresh deal', async () => {
      await host.endDeal();
      await expect(header).toHaveAttribute('data-phase', 'preparing', {
        timeout: BROADCAST_SETTLE_MS,
      });
      await member.expectRoomActionAbsent(TESTIDS.roomViewIdentityButton);
      await host.deal();
      await expect(header).toHaveAttribute('data-phase', 'active', {
        timeout: BROADCAST_SETTLE_MS,
      });
      await member.openHand();
    });
  } finally {
    await closeAll(fixture);
  }
});
