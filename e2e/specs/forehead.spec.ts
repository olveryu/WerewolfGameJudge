import { getForeheadDeck } from '@game-judge/game-engine/games/forehead/public';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { ForeheadRoomPage } from '../pages/ForeheadRoomPage';

test.setTimeout(120_000);

async function currentSeat(players: ForeheadRoomPage[]) {
  const active = async () => Promise.all(players.map((room) => room.pick.isVisible()));
  await expect
    .poll(async () => (await active()).filter(Boolean).length, { timeout: BROADCAST_SETTLE_MS })
    .toBe(1);
  return (await active()).indexOf(true);
}

test('Forehead clears an interrupted pick, locks a miss, ranks both solvers and restarts', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 2);
  try {
    const rooms = fixture.pages.map((page) => new ForeheadRoomPage(page));
    const host = rooms[0]!;
    const guest = rooms[1]!;
    await test.step('configure two packs and narrow the deal to objects', async () => {
      await host.createTable(2);
      await host.seatAt(0);
      await guest.joinViaCode(await host.getRoomCode());
      await guest.seatAt(1);
      await host.deal(true);
      const objects = new Set(getForeheadDeck('objects').map((card) => card.id));
      for (const [seat, room] of rooms.entries()) {
        expect((await room.candidateIds()).every((id) => objects.has(id))).toBe(true);
        await expect(room.player(seat)).toHaveCount(0);
      }
      await guest.expectRoomActionAbsent(TESTIDS.skipTurnButton);
      await guest.expectRoomActionAbsent(TESTIDS.restartButton);
    });
    const first = await currentSeat(rooms);
    const actor = rooms[first]!;
    const other = rooms[1 - first]!;
    const answer = await other.identity(first);
    const secondAnswer = await actor.identity(1 - first);
    await test.step('abandon a draft while offline and backgrounded, then miss and pass', async () => {
      const ids = await actor.candidateIds();
      expect(ids).toContain(answer.id);
      expect(ids).not.toContain(secondAnswer.id);
      await actor.select(answer.id);
      await actor.interruptSelection();
      const wrong = ids.find((id) => id !== answer.id)!;
      await actor.guess(wrong, 'wrong');
      await other.passTurn();
      await expect(actor.pick).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      await expect(actor.card(wrong)).toBeDisabled();
    });
    await test.step('solve from the other screen and rank the lower penalty first', async () => {
      await actor.guess(answer.id, 'solved');
      await other.guess(secondAnswer.id, 'ended');
      for (const room of rooms) {
        await expect(room.champion(1 - first)).toContainText(secondAnswer.name, {
          timeout: BROADCAST_SETTLE_MS,
        });
        await expect(room.champion(first)).toHaveCount(0);
        await expect(room.result).toContainText(answer.name);
      }
      await guest.review();
      await host.expectPhase('lobby', await host.restart());
      await guest.expectPhase('lobby', BROADCAST_SETTLE_MS);
      await expect(guest.result).toHaveCount(0);
      await host.expectSeatCount(2);
    });
  } finally {
    await closeAll(fixture);
  }
});

test('Forehead hides cards from public viewers and ties two solvers after moderation', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 6);
  try {
    const rooms = fixture.pages.map((page) => new ForeheadRoomPage(page));
    const host = rooms[0]!;
    const players = rooms.slice(1, 5);
    const spectator = rooms[5]!;
    await test.step('seat four humans without the host and admit a spectator', async () => {
      await host.createTable(4);
      const code = await host.getRoomCode();
      for (const [seat, player] of players.entries()) {
        await player.joinViaCode(code);
        await player.seatAt(seat);
      }
      await host.deal();
      await spectator.joinViaCode(code);
      for (const viewer of [host, spectator]) await viewer.expectPublicOnly('正在旁观');
      await spectator.expectRoomActionAbsent(TESTIDS.skipTurnButton);
    });
    const skipped = await currentSeat(players);
    const next = (skipped + 1) % 4;
    const last = (skipped + 2) % 4;
    const quitter = (skipped + 3) % 4;
    await test.step('skip, remove the now waiting seat and surrender from another device', async () => {
      await host.skipTurn(skipped);
      await expect(players[next]!.pick).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      await host.removeWaiting(skipped);
      await players[skipped]!.expectPublicOnly('房主已将你移出座位');
      await players[quitter]!.surrender();
      await expect(players[quitter]!.candidates).toHaveCount(0);
    });
    await test.step('award equal first place and distinguish both unranked players', async () => {
      const firstAnswer = await players[last]!.identity(next);
      const lastAnswer = await players[next]!.identity(last);
      await players[next]!.guess(firstAnswer.id, 'solved');
      await players[last]!.guess(lastAnswer.id, 'ended');
      for (const viewer of rooms) {
        await expect(viewer.champion(next)).toContainText('并列第 1', {
          timeout: BROADCAST_SETTLE_MS,
        });
        await expect(viewer.champion(last)).toContainText('并列第 1');
        await expect(viewer.unranked(skipped)).toContainText('退出');
        await expect(viewer.unranked(quitter)).toContainText('认输');
      }
    });
  } finally {
    await closeAll(fixture);
  }
});

test('Forehead isolates marks and shields the seated host across two test-seat takeovers', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 2);
  try {
    const host = new ForeheadRoomPage(fixture.pages[0]);
    const guest = new ForeheadRoomPage(fixture.pages[1]!);
    await test.step('add two controllable test seats alongside two real players', async () => {
      await host.createTable(4);
      await host.seatAt(0);
      await guest.joinViaCode(await host.getRoomCode());
      await guest.seatAt(1);
      const filled = await host.clickRoomActionAndConfirm(
        TESTIDS.roomFillBotsButton,
        '填充机器人？',
        'room.seat.fillBots',
      );
      await expect(host.getSeatTile(3), filled.uiMessage('last seat filled')).toHaveAttribute(
        'data-empty',
        'false',
      );
      await host.deal();
    });
    await test.step('keep each controlled answer and local exclusion in its own panel', async () => {
      const base = await host.candidateIds();
      const mark = host.card(base[0]!);
      const two = await guest.identity(2);
      const three = await guest.identity(3);
      await host.control(2);
      await expect(host.card(two.id)).toBeVisible();
      await expect(host.card(three.id)).toHaveCount(0);
      await mark.click();
      await expect(mark).toHaveAccessibleName(/已排除/);
      await host.release();
      await expect(mark).toHaveAccessibleName(/点按排除$/);
      await host.control(3);
      await expect(host.card(three.id)).toBeVisible();
      await expect(host.card(two.id)).toHaveCount(0);
      await expect(mark).toHaveAccessibleName(/点按排除$/);
      await host.release();
      await host.control(2);
      await expect(mark).toHaveAccessibleName(/已排除/);
    });
  } finally {
    await closeAll(fixture);
  }
});
