import { createHash } from 'node:crypto';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS, TIMED_ADVANCE_MS } from '../helpers/budgets';
import { expectColorRows } from '../helpers/drawing';
import { waitForAppReady } from '../helpers/home';
import { closeReviewDialog } from '../helpers/image-sharing';
import { gotoWithRetry } from '../helpers/ui';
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
    const finals: string[] = [];
    const receipts: unknown[] = [];
    let replayReads = 0;
    for (const page of fixture.pages) {
      page.on('request', (request) => {
        if (request.method() === 'GET' && request.url().endsWith('/replay')) replayReads++;
      });
    }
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
      receipts.push(
        ...(await Promise.all(rooms.map((room, seat) => room.drawAndUpload(seat, prompts[seat]!)))),
      );
      return prompts;
    });
    for (const [artist, word] of words.entries()) {
      await test.step(`bluff, vote and reveal picture ${artist + 1}`, async () => {
        await Promise.all(rooms.map((room) => room.expectArtwork()));
        const picture = fixture.pages[0].getByTestId(TESTIDS.drawbluffPictureImage);
        await expectColorRows(picture);
        finals.push(
          await picture.evaluate((image) => {
            if (!(image instanceof HTMLImageElement)) throw new Error('Expected drawing image');
            return image.src;
          }),
        );
        const bytes = Buffer.from(finals[artist]!.split(',')[1]!, 'base64');
        expect(receipts[artist]).toMatchObject({
          snapshot: {
            state: {
              match: {
                artworks: expect.arrayContaining([
                  expect.objectContaining({
                    artistSeat: artist,
                    media: expect.objectContaining({
                      byteLength: bytes.length,
                      sha256: createHash('sha256').update(bytes).digest('hex'),
                    }),
                  }),
                ]),
              },
            },
          },
        });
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
      const code = await host.getRoomCode();
      const visitor = await createPlayerContexts(browser, 1);
      try {
        const guest = new DrawbluffRoomPage(visitor.pages[0]);
        for (const [room, page] of [
          [host, fixture.pages[0]],
          [guest, visitor.pages[0]],
        ] as const) {
          if (room === guest) {
            for (const player of fixture.pages) {
              await gotoWithRetry(player, '/');
              await waitForAppReady(player);
            }
            await guest.joinViaCode(code);
          }
          await room.clickRoomAction(TESTIDS.roomReviewOpenButton);
          const review = page.getByTestId(TESTIDS.roomReviewDialog);
          for (const [index, src] of finals.entries()) {
            await review
              .getByTestId(TESTIDS.galleryPagerNextButton(TESTIDS.roomReviewDialog))
              .click();
            const image = review.getByTestId(TESTIDS.roomReviewImage);
            await expectColorRows(image);
            expect((await image.getAttribute('src')) === src).toBe(true);
            await test.info().attach(`drawing-${room === guest ? 'visitor' : 'player'}-${index}`, {
              body: await image.screenshot(),
              contentType: 'image/png',
            });
            const playback = review.getByTestId(TESTIDS.roomReviewPlayback);
            if (room === host) expect(replayReads).toBe(index);
            await playback.click();
            await expect(playback).toHaveText('停止播放');
          }
          await closeReviewDialog(page);
        }
      } finally {
        await closeAll(visitor);
      }
      for (const room of rooms) await room.joinViaCode(code);
      await host.expectPhase('lobby', await host.restart());
      for (const room of rooms.slice(1)) await room.expectPhase('lobby', BROADCAST_SETTLE_MS);
      await host.expectSeatCount(4);
    });
  } finally {
    await closeAll(fixture);
  }
});
