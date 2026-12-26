import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS, TIMED_ADVANCE_MS } from '../helpers/budgets';
import { DrawbluffRoomPage } from '../pages/DrawbluffRoomPage';

test.setTimeout(180_000);

// Seat order, not rank order. The artist earns two correct guesses; the second
// guesser fools the first. A turn as artist preserves the correct-answer streak.
const gains = [
  [2000, 0, 1500, 1000],
  [0, 2000, 1750, 1250],
  [0, 1500, 2000, 1500],
  [0, 1750, 1500, 2000],
] as const;

test('Drawbluff plays all four drawings, reveals votes and resets the table', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 4);
  try {
    const rooms = fixture.pages.map((page) => new DrawbluffRoomPage(page));
    const host = rooms[0]!;
    const names: string[] = [];
    const totals = rooms.map(() => 0);
    await test.step('seat four players and deal private prompts', async () => {
      await fixture.pages[1]!.setViewportSize({ width: 390, height: 844 });
      await host.createFourSeats();
      const code = await host.getRoomCode();
      for (const [seat, room] of rooms.entries()) {
        if (seat !== 0) await room.joinViaCode(code);
        await room.seatAt(seat);
        names.push(await fixture.pages[seat]!.getByTestId(TESTIDS.seatNameRow(seat)).innerText());
      }
      const begun = await host.startGame();
      await host.expectPhase('playing', begun);
    });
    const words = await test.step('choose distinct prompts and upload real strokes', async () => {
      const prompts: string[] = [];
      for (const [seat, room] of rooms.entries())
        prompts.push(await room.chooseWord(seat === rooms.length - 1));
      expect(new Set(prompts).size).toBe(rooms.length);
      await Promise.all(rooms.map((room, seat) => room.drawAndUpload(seat, prompts[seat]!)));
      return prompts;
    });
    for (const [artist, word] of words.entries()) {
      await test.step(`bluff, vote and reveal picture ${artist + 1}`, async () => {
        await Promise.all(rooms.map((room) => room.expectArtwork()));
        const painter = rooms[artist]!;
        await expect(painter.answerTask).toContainText(word);
        await expect(painter.answerInput).toHaveCount(0);
        const guessers = rooms.filter((room) => room !== painter);
        const lies = ['会跳舞的茶壶', '迷路的月亮', '迟到的雨伞'];
        for (const [index, room] of guessers.entries()) {
          await expect(room.answerTask).not.toContainText(word);
          await room.bluff(lies[index]!);
          // Leave two answers outstanding so no settlement timer runs during the reload.
          if (artist === 0 && index === 0) await room.restoreBluff(lies[index]!);
        }
        await expect(fixture.pages[artist]!.getByTestId(TESTIDS.drawbluffVoteTask)).toContainText(
          word,
          { timeout: TIMED_ADVANCE_MS },
        );
        await expect(painter.choices).toHaveCount(0);
        await Promise.all(
          guessers.map((room, index) => room.vote(lies[index]!, index === 0 ? lies[1]! : word)),
        );
        const scores = gains[artist]!.map((delta, seat) => {
          const total = totals[seat]! + delta;
          totals[seat] = total;
          return { seat, name: names[seat]!, delta, total };
        }).sort((a, b) => b.total - a.total);
        for (const [viewer, room] of rooms.entries()) {
          await expect(room.reveal).toContainText('真正的题目', { timeout: TIMED_ADVANCE_MS });
          await expect(room.reveal).toContainText(word);
          await expect(room.reveal).toContainText(lies[1]!);
          await expect(room.reveal).toContainText('骗到');
          await room.expectRanking(scores, viewer, false);
          if (room !== host) await expect(room.next).toHaveCount(0);
        }
        await host.advance(artist === words.length - 1);
      });
    }
    await test.step('show final standings to everyone and return to the same lobby', async () => {
      const standings = totals
        .map((total, seat) => ({ seat, name: names[seat]!, total, delta: 0 }))
        .sort((a, b) => b.total - a.total);
      for (const [viewer, page] of fixture.pages.entries()) {
        await expect(page.getByTestId(TESTIDS.drawbluffEnded)).toContainText('最终排名', {
          timeout: BROADCAST_SETTLE_MS,
        });
        await rooms[viewer]!.expectRanking(standings, viewer, true);
      }
      await rooms[1]!.expectRoomActionAbsent(TESTIDS.restartButton);
      await host.expectPhase('lobby', await host.restart());
      for (const room of rooms.slice(1)) await room.expectPhase('lobby', BROADCAST_SETTLE_MS);
      await host.expectSeatCount(4);
    });
  } finally {
    await closeAll(fixture);
  }
});
