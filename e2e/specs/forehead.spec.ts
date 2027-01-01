import { getForeheadDeck } from '@game-judge/game-engine/games/forehead/public';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS } from '../helpers/budgets';
import { ForeheadRoomPage } from '../pages/ForeheadRoomPage';

test.setTimeout(120_000);

async function currentSeat(players: ForeheadRoomPage[]) {
  const active = async () => Promise.all(players.map((room) => room.asked.isVisible()));
  await expect
    .poll(async () => (await active()).filter(Boolean).length, { timeout: BROADCAST_SETTLE_MS })
    .toBe(1);
  return (await active()).indexOf(true);
}

test('Forehead charges questions and misses, announces solves, ranks both players and restarts', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 2);
  try {
    const rooms = fixture.pages.map((page) => new ForeheadRoomPage(page));
    const host = rooms[0]!;
    const guest = rooms[1]!;
    await test.step('drop a pack in the lobby card and deal only from the other', async () => {
      await host.createTable(2);
      await host.seatAt(0);
      await guest.joinViaCode(await host.getRoomCode());
      await guest.seatAt(1);
      await expect(guest.themes).toContainText('动物');
      await host.dropPack('animals');
      await expect(guest.themes).not.toContainText('动物', { timeout: BROADCAST_SETTLE_MS });
      await expect(guest.themes).toContainText('日常物件');
      await host.deal();
      const objects = new Set(getForeheadDeck('objects').map((card) => card.id));
      for (const [seat, room] of rooms.entries()) {
        expect((await room.candidateIds()).every((id) => objects.has(id))).toBe(true);
        await room.expectHiddenIdentities(2, seat);
      }
      await guest.expectRoomActionAbsent(TESTIDS.skipTurnButton);
      await guest.expectRoomActionAbsent(TESTIDS.restartButton);
    });
    const first = await currentSeat(rooms);
    const actor = rooms[first]!;
    const other = rooms[1 - first]!;
    const answer = await other.identity(first);
    const secondAnswer = await actor.identity(1 - first);
    const ids = await actor.candidateIds();
    expect(ids).toContain(answer.id);
    expect(ids).not.toContain(secondAnswer.id);
    const [wrong, crossed] = ids.filter((id) => id !== answer.id);
    await test.step('abandon a draft while offline and backgrounded, then miss', async () => {
      await actor.ask(true);
      await actor.select(answer.id);
      await actor.interruptSelection();
      await actor.guess(wrong!, 'wrong');
      await other.expectProgress(first, 2, 1);
    });
    await test.step('take a free turn while the waiting player crosses a card out', async () => {
      await actor.crossOut(crossed!);
      await other.expectProgress(first, 2, 2);
      await actor.restoreMarks();
      await other.expectProgress(first, 2, 1);
      await other.ask(false);
      await other.passTurn();
      await expect(actor.asked).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      await actor.expectProgress(1 - first, 0, 0);
      await expect(actor.card(wrong!)).toBeDisabled();
    });
    await test.step('solve on both screens and rank the lower penalty first', async () => {
      await actor.ask(false);
      await Promise.all([
        actor.guess(answer.id, 'solved'),
        other.expectNews(`身份是${answer.name}`),
      ]);
      await other.ask(false);
      await Promise.all([
        other.guess(secondAnswer.id, 'ended'),
        actor.expectNews('大家都猜完了，本局结束'),
      ]);
      for (const room of rooms) {
        await expect(room.champion(1 - first)).toContainText(secondAnswer.name, {
          timeout: BROADCAST_SETTLE_MS,
        });
        await expect(room.champion(first)).toHaveCount(0);
        await expect(room.result).toContainText(answer.name);
      }
      await guest.review(1 - first, secondAnswer.name, answer.name);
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
    const solver = (skipped + 2) % 4;
    const last = (skipped + 3) % 4;
    const nextAnswer = await players[solver]!.identity(next);
    const solverAnswer = await players[next]!.identity(solver);
    await test.step('skip a turn at either answer and remove the now waiting seat', async () => {
      await host.skipTurn(skipped);
      await players[next]!.ask(true);
      await host.removePlayer(skipped);
      await players[skipped]!.expectPublicOnly('房主已将你移出座位');
      await host.skipTurn(next);
      await expect(players[solver]!.asked).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      // Skipping keeps what the turn already cost.
      await players[solver]!.expectProgress(next, 1, 0);
    });
    await test.step('announce a solve without telling public viewers the card', async () => {
      const { name } = solverAnswer;
      await players[solver]!.ask(true);
      await Promise.all([
        players[solver]!.guess(solverAnswer.id, 'solved'),
        host.expectNews('猜中了！', name),
      ]);
      for (const viewer of rooms) await viewer.expectSolvedCount(1, 4);
      for (const viewer of [spectator, players[skipped]!]) {
        await expect(viewer.stage).not.toContainText(name);
      }
    });
    await test.step('award equal first place and list both removed players as unranked', async () => {
      await host.removePlayer(last);
      await players[next]!.ask(false);
      await players[next]!.guess(nextAnswer.id, 'ended');
      for (const viewer of rooms) {
        for (const seat of [next, solver]) {
          await expect(viewer.champion(seat)).toContainText('并列第 1', {
            timeout: BROADCAST_SETTLE_MS,
          });
        }
        for (const seat of [skipped, last]) {
          await expect(viewer.unranked(seat)).toContainText('退出');
        }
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
    await test.step('keep each controlled answer and mark in its own panel', async () => {
      const base = await host.candidateIds();
      const mark = host.card(base[0]!);
      const two = await guest.identity(2);
      const three = await guest.identity(3);
      await host.control(2);
      // Neither the seat acted for nor the host's own identity shows to the host.
      await host.expectHiddenIdentities(4, 0, 2);
      await expect(host.card(two.id)).toBeVisible();
      await expect(host.card(three.id)).toHaveCount(0);
      await host.crossOut(base[0]!);
      await guest.expectProgress(2, 0, 1);
      await host.control(3);
      await expect(host.card(three.id)).toBeVisible();
      await expect(host.card(two.id)).toHaveCount(0);
      await expect(mark).toHaveAccessibleName(/点按排除$/);
      await host.control(2);
      await expect(mark).toHaveAccessibleName(/已排除/);
      await host.release();
      await expect(mark).toHaveAccessibleName(/点按排除$/);
    });
  } finally {
    await closeAll(fixture);
  }
});
