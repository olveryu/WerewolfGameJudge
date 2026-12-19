/**
 * Full-browser Pictionary relay from room creation through synchronized results. Every relay step
 * is untimed: it closes only once every seat (bots marked by the host's takeover) is done and the
 * shared 5 s settle countdown has run out; then each client hands in its ready draft.
 */

import {
  DEFAULT_PICTIONARY_CONFIG,
  getPictionaryRelayStepCount,
  REASON_PICTIONARY_TASK_ALREADY_SUBMITTED,
} from '@game-judge/game-engine/games/pictionary/public';
import type { Page } from '@playwright/test';

import { FETCH_RETRY_COUNT } from '../../packages/web/src/config/networkRetry';
import { TESTIDS } from '../../packages/web/src/testids';
import {
  closeAll,
  createPlayerContexts,
  expect,
  type MultiPlayerFixture,
  test,
} from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  COLLECTION_UPLOAD_RETRIES_EXHAUSTED_MS,
  deadlineAdvanceMs,
  PICTIONARY_ALBUM_END_HOLD_CAP_MS,
  PICTIONARY_ALBUM_END_HOLD_MS,
  POLL_INTERVAL_MS,
  READY_COUNTDOWN_COLLECTION_MS,
  RELAY_STEP_ADVANCE_MS,
  SETTLE_COUNTDOWN_SECONDS,
  UNTIMED_STEP_HOLD_MS,
  UPLOAD_RETRIES_EXHAUSTED_MS,
} from '../helpers/budgets';
import { awaitCommit, commandFramesOf, gateCommandFrames } from '../helpers/command-frames';
import {
  closeReviewDialog,
  downloadReviewImage,
  expectWeChatImageShare,
  readPngSize,
} from '../helpers/image-sharing';
import { definePhaseExpiryTests } from '../helpers/phase-expiry';
import { freezeEditor, openRelayEditor } from '../helpers/relay-editor';
import { HomePage } from '../pages/HomePage';
import { PictionaryConfigPage } from '../pages/PictionaryConfigPage';
import { PictionaryRoomPage } from '../pages/PictionaryRoomPage';

const PLAYER_COUNT = 4;
const RELAY_STEP_COUNT = getPictionaryRelayStepCount(PLAYER_COUNT);
const TOTAL_GALLERY_ENTRIES = PLAYER_COUNT * RELAY_STEP_COUNT;
const OPENING_PROMPTS = ['月球上的猫', '云端城堡', '跳舞的花', '海上火车'] as const;
const GUESS_SUBMISSIONS = [[' 太阳 还没写完 ', '小屋', '花朵', '帆船']] as const;

/** The prompt the host writes for a bot seat it takes over (bots are marked done by hand). */
const BOT_PROMPT = '机器人的题目';

async function promptForEveryPlayer(
  rooms: readonly PictionaryRoomPage[],
  prompts: readonly string[],
): Promise<void> {
  await Promise.all(
    rooms.map((room, playerIndex) => room.completePromptEditing(prompts[playerIndex]!)),
  );
}

async function guessForEveryPlayer(
  rooms: readonly PictionaryRoomPage[],
  guesses: readonly string[],
): Promise<void> {
  await Promise.all(
    rooms.map((room, playerIndex) => room.completeGuessEditing(guesses[playerIndex]!)),
  );
}

async function expectGalleryPositionForEveryPlayer(
  rooms: readonly PictionaryRoomPage[],
  chain: number,
  entry: number,
): Promise<void> {
  await Promise.all(
    rooms.map((room) => room.expectGalleryPosition(chain, entry, PLAYER_COUNT, RELAY_STEP_COUNT)),
  );
}

/** Create a four-player room (bots fill missing seats), seat everyone and open the prompt step. */
async function reachPromptStep(fixture: MultiPlayerFixture): Promise<void> {
  const rooms = fixture.pages.map((page) => new PictionaryRoomPage(page));
  const hostPage = fixture.pages[0];
  const hostRoom = rooms[0]!;
  await new HomePage(hostPage).clickCreateRoom('pictionary');
  const config = new PictionaryConfigPage(hostPage);
  await config.waitForCreateMode();
  await config.configureFourPlayerManualGame();
  await config.createRoom();
  await hostRoom.waitForReady('created');
  const roomCode = await hostRoom.getRoomCode();
  await hostRoom.seatAt(0);
  for (let playerIndex = 1; playerIndex < rooms.length; playerIndex += 1) {
    await rooms[playerIndex]!.joinViaCode(roomCode);
    await rooms[playerIndex]!.seatAt(playerIndex);
  }
  if (rooms.length < PLAYER_COUNT)
    await hostRoom.clickRoomActionAndConfirm(
      TESTIDS.roomFillBotsButton,
      '填充机器人？',
      'room.seat.fillBots',
    );
  await hostRoom.startRound();
  await Promise.all(rooms.map((room) => room.expectPromptStep(1, RELAY_STEP_COUNT)));
}

/**
 * Mark a bot seat's prompt done from this host page: take the seat over, write and complete its
 * prompt, release it. The bot's draft lives only on this page.
 */
async function readyBotPrompt(page: Page, seat: number, text: string): Promise<void> {
  await page.getByTestId(TESTIDS.roomStageRosterChip).click();
  await page.getByTestId(TESTIDS.roomStageTakeOverButton(seat)).click();
  await expect(page.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
  await new PictionaryRoomPage(page).completePromptEditing(text);
  await page.getByTestId(TESTIDS.controlledSeatReleaseButton).click();
  await expect(page.getByTestId(TESTIDS.controlledSeatBanner)).toHaveCount(0);
}

/**
 * Every seat marks its opening prompt done (the host marks the bots): the last mark arms the
 * shared 5 s settle countdown, after which the prompts are collected.
 */
async function readyEveryPrompt(fixture: MultiPlayerFixture): Promise<void> {
  await promptForEveryPlayer(
    fixture.pages.map((page) => new PictionaryRoomPage(page)),
    OPENING_PROMPTS.slice(0, fixture.pages.length),
  );
  for (let seat = fixture.pages.length; seat < PLAYER_COUNT; seat += 1)
    await readyBotPrompt(fixture.pages[0], seat, BOT_PROMPT);
}

/** The prompt step with every prompt done: its settle countdown is the deadline crossed. */
async function reachArmedPromptStep(fixture: MultiPlayerFixture): Promise<void> {
  await reachPromptStep(fixture);
  await readyEveryPrompt(fixture);
}

/** Every page shows the drawing step that follows the collected prompt step. */
async function expectExpiryDrawingStep(
  fixture: MultiPlayerFixture,
  budgetMs: number,
): Promise<void> {
  for (const page of fixture.pages) {
    await expect(page.getByTestId(TESTIDS.roomStageChip('step'))).toHaveText(
      `第 2/${RELAY_STEP_COUNT} 棒`,
      { timeout: budgetMs },
    );
  }
  await Promise.all(
    fixture.pages.map((page) =>
      new PictionaryRoomPage(page).expectDrawingStep(2, RELAY_STEP_COUNT),
    ),
  );
}

test.describe.configure({ mode: 'serial' });
test.setTimeout(300_000);

test.describe('Pictionary', () => {
  test('the losing host text page still delivers its bot after the winner leaves', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT - 1);
    const host = fixture.pages[0];
    const gate = await gateCommandFrames(host);
    try {
      await reachPromptStep(fixture);
      // A page that closes again marks the bot done: no open page keeps the bot's draft, so the
      // host page probes the bot blank at collection and delivers it empty.
      const botPage = await openRelayEditor(host);
      await readyBotPrompt(botPage.editor, PLAYER_COUNT - 1, BOT_PROMPT);
      await botPage.editor.close();
      const winner = await openRelayEditor(host);
      await winner.editor.getByTestId(TESTIDS.pictionaryTextInput).fill(OPENING_PROMPTS[0]);
      await new PictionaryRoomPage(host).completePromptEditing('另一份题目');
      winner.pause();
      // Hold a native shared bot claim until the competing host command is rejected.
      await host.evaluate(() => {
        const request = navigator.locks.request.bind(navigator.locks);
        Object.defineProperty(navigator.locks, 'request', {
          value: (name: string, options: LockOptions, run: LockGrantedCallback<unknown>) => {
            if (name.startsWith('relay-editor:') && options.mode !== 'shared') {
              void request(
                name,
                { mode: 'shared' },
                () =>
                  new Promise<void>((resolve) =>
                    document.addEventListener('release-bot', () => resolve(), { once: true }),
                  ),
              );
            }
            return request(name, options, run);
          },
        });
      });
      const since = commandFramesOf(host).mark();
      const written = commandFramesOf(winner.editor).mark();
      // Waiting before the last marks: the gate holds only commands that already have a waiter.
      const heldText = gate.waitForHeld('pictionary.text.submit', RELAY_STEP_ADVANCE_MS);
      // The last prompts done arm the countdown; its collection sends the host page's text.
      await promptForEveryPlayer(
        fixture.pages.slice(1).map((page) => new PictionaryRoomPage(page)),
        OPENING_PROMPTS.slice(1, fixture.pages.length),
      );
      const held = await heldText;
      await expect
        .poll(() =>
          host.evaluate(async () =>
            (await navigator.locks.query()).pending?.some((lock) =>
              lock.name?.startsWith('relay-editor:'),
            ),
          ),
        )
        .toBe(true);
      winner.resume();
      await awaitCommit(winner.editor, 'pictionary.text.submit', {
        since: written,
        emitBudgetMs: RELAY_STEP_ADVANCE_MS,
      });
      await winner.editor.close();
      held.release();
      await expect
        .poll(
          () =>
            commandFramesOf(host)
              .results()
              .find((item) => item.commandId === held.commandId)?.result,
        )
        .toMatchObject({ kind: 'rejected', reason: REASON_PICTIONARY_TASK_ALREADY_SUBMITTED });
      await host.evaluate(() => document.dispatchEvent(new Event('release-bot')));
      const bot = await awaitCommit(host, 'pictionary.task.empty.submit', {
        since,
        emitBudgetMs: RELAY_STEP_ADVANCE_MS,
      });
      expect(bot.attempts).toBe(1);
      await expectExpiryDrawingStep(fixture, RELAY_STEP_ADVANCE_MS);
      expect(
        commandFramesOf(host)
          .commands()
          .filter((item) => item.commandType === 'pictionary.task.empty.submit'),
      ).toHaveLength(1);
    } finally {
      await gate.stop();
      await closeAll(fixture);
    }
  });

  test('retries the host PNG before a frozen sibling releases its bot drawing', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT - 1);
    try {
      await reachArmedPromptStep(fixture);
      await expectExpiryDrawingStep(fixture, RELAY_STEP_ADVANCE_MS);
      const host = fixture.pages[0];
      const sibling = await openRelayEditor(host);
      const bot = new PictionaryRoomPage(sibling.editor);
      await sibling.editor.getByTestId(TESTIDS.roomStageRosterChip).click();
      await sibling.editor.getByTestId(TESTIDS.roomStageTakeOverButton(3)).click();
      await expect(sibling.editor.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
      await bot.drawStroke(1);
      await bot.completeDrawingEditing();
      const rooms = fixture.pages.map((page) => new PictionaryRoomPage(page));
      await rooms[0]!.drawStroke(0);
      await rooms[0]!.completeDrawingEditing();
      sibling.pause();
      const thaw = await freezeEditor(sibling.editor);
      const routePattern = /\/submissions\/[^/?]+(?:\?.*)?$/;
      await host.route(routePattern, (route) => route.abort('failed'));
      for (const room of rooms.slice(1)) {
        await room.drawStroke(1);
        await room.completeDrawingEditing();
      }
      // The last drawing done arms the countdown; its collection then fails on the host page.
      await expect(host.getByTestId(TESTIDS.pictionaryWaitingCard)).toContainText(
        '发送暂未成功，正在自动重试',
        { timeout: COLLECTION_UPLOAD_RETRIES_EXHAUSTED_MS },
      );
      const delivered = host.waitForResponse(
        (response) =>
          routePattern.test(response.url()) &&
          response.status() === 200 &&
          response.request().method() === 'PUT',
        { timeout: UPLOAD_RETRIES_EXHAUSTED_MS },
      );
      await host.unroute(routePattern);
      await delivered;
      await thaw();
      sibling.resume();
      await Promise.all(rooms.map((room) => room.expectGuessStep(3, RELAY_STEP_COUNT)));
    } finally {
      await closeAll(fixture);
    }
  });

  test('a blank sibling reaching collection first cannot replace text or PNG', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
    try {
      await reachPromptStep(fixture);
      const blank = fixture.pages[0];
      const sibling = await openRelayEditor(blank);
      const editor = new PictionaryRoomPage(sibling.editor);
      const others = fixture.pages.slice(1).map((page) => new PictionaryRoomPage(page));
      await editor.completePromptEditing(OPENING_PROMPTS[0]);
      sibling.pause();
      const thaw = await freezeEditor(sibling.editor);
      await promptForEveryPlayer(others, OPENING_PROMPTS.slice(1));
      // Collection starts once the countdown the last prompt armed runs out.
      await expect(blank.getByTestId(TESTIDS.pictionaryWaitingCard)).toBeVisible({
        timeout: READY_COUNTDOWN_COLLECTION_MS,
      });
      await thaw();
      sibling.resume();
      const rooms = fixture.pages.map((page) => new PictionaryRoomPage(page));
      await Promise.all(
        [...rooms, editor].map((room) => room.expectDrawingStep(2, RELAY_STEP_COUNT)),
      );
      const prompts = await Promise.all(
        fixture.pages.map((page) => page.getByTestId(TESTIDS.roomTaskHeadingContent).innerText()),
      );
      expect(prompts).toContain(OPENING_PROMPTS[0]);
      await editor.drawStroke(0);
      await editor.completeDrawingEditing();
      await blank.evaluate(() => {
        const request = navigator.locks.request.bind(navigator.locks);
        Object.defineProperty(navigator.locks, 'request', {
          value: (name: string, options: LockOptions, callback: LockGrantedCallback<unknown>) => {
            const result = request(name, options, callback);
            if (name.startsWith('pictionary:')) {
              void result.then(() => document.dispatchEvent(new Event('drawing-probed')));
            }
            return result;
          },
        });
      });
      const probed = blank.evaluate(
        () =>
          new Promise<void>((resolve) =>
            document.addEventListener('drawing-probed', () => resolve(), { once: true }),
          ),
      );
      const pngRoute = /\/submissions\/[^/?]+(?:\?.*)?$/;
      const allowRecovery = Promise.withResolvers<void>();
      const original = Promise.withResolvers<string>();
      const recovered = Promise.withResolvers<string>();
      await sibling.editor.route(pngRoute, async (route) => {
        original.resolve(route.request().url());
        await allowRecovery.promise;
        await route.abort('failed');
      });
      await blank.route(pngRoute, async (route) => {
        await allowRecovery.promise;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        recovered.resolve(route.request().url());
        await route.fulfill({ response });
      });
      const mark = commandFramesOf(blank).mark();
      sibling.pause();
      for (const room of others) {
        await room.drawStroke(1);
        await room.completeDrawingEditing();
      }
      await expect(blank.getByTestId(TESTIDS.pictionaryWaitingCard)).toBeVisible({
        timeout: READY_COUNTDOWN_COLLECTION_MS,
      });
      await probed;
      await expect
        .poll(() =>
          blank.evaluate(async () =>
            (await navigator.locks.query()).pending?.some((lock) =>
              lock.name?.startsWith('relay-editor:'),
            ),
          ),
        )
        .toBe(true);
      sibling.resume();
      const url = await original.promise;
      const resumeEditor = await freezeEditor(sibling.editor);
      allowRecovery.resolve();
      expect(await recovered.promise).toBe(url);
      await Promise.all(rooms.map((room) => room.expectGuessStep(3, RELAY_STEP_COUNT)));
      expect(
        commandFramesOf(blank)
          .commands()
          .filter(
            (item) =>
              item.seq > mark.seq &&
              ['pictionary.drawing.reserve', 'pictionary.task.empty.submit'].includes(
                item.commandType,
              ),
          ),
      ).toEqual([]);
      await resumeEditor();
    } finally {
      await closeAll(fixture);
    }
  });

  test('four real players complete a prompt-first relay and synchronized gallery', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
    const rooms = fixture.pages.map((page) => new PictionaryRoomPage(page));
    const hostPage = fixture.pages[0];
    const hostRoom = rooms[0]!;

    try {
      await fixture.pages[1]!.setViewportSize({ width: 390, height: 844 });
      await fixture.pages[2]!.setViewportSize({ width: 320, height: 740 });
      await test.step('create a deterministic four-player room', async () => {
        await new HomePage(hostPage).clickCreateRoom('pictionary');
        const config = new PictionaryConfigPage(hostPage);
        await config.waitForCreateMode();
        await config.configureFourPlayerManualGame();
        await config.createRoom();
        await hostRoom.waitForReady('created');

        await hostRoom.clickRoomAction(TESTIDS.roomGuideButton('pictionary'));
        const guide = hostPage.getByTestId(TESTIDS.gameGuideScreenRoot('pictionary'));
        await expect(guide.getByTestId(TESTIDS.gameGuideHeading)).toHaveText(
          '画得像不像不重要，传得离谱才有趣',
        );
        await guide.getByTestId(TESTIDS.gameRulesTab('full')).click();
        await expect(guide).toContainText('接龙流程');
        await hostPage.screenshot({ path: test.info().outputPath('pictionary-guide.png') });
        await hostPage.getByTestId(TESTIDS.roomDialogCloseButton).click();
        await expect(guide).toBeHidden();

        const roomCode = await hostRoom.getRoomCode();
        await hostRoom.seatAt(0);
        for (let playerIndex = 1; playerIndex < PLAYER_COUNT; playerIndex += 1) {
          const room = rooms[playerIndex]!;
          await room.joinViaCode(roomCode);
          await room.seatAt(playerIndex);
        }
      });

      await test.step('start with a private prompt from every player', async () => {
        await hostRoom.startRound();
        await expect(hostPage.getByTestId(TESTIDS.roomScreenRoot)).not.toContainText('结束本棒');
        await Promise.all(rooms.map((room) => room.expectPromptStep(1, RELAY_STEP_COUNT)));
        await expect(hostPage.getByTestId(TESTIDS.roomGuideButton('pictionary'))).toHaveCount(0);
        await hostRoom.expectPhoneSizedStage();
        await Promise.all(rooms.map((room) => room.expectTaskFitsViewport('prompt')));
        await expect(hostPage.getByTestId(TESTIDS.roomStageTimer)).toHaveCount(0);
        await promptForEveryPlayer(rooms.slice(1), OPENING_PROMPTS.slice(1));
        // The host's mark is the last: it arms the countdown, and 继续编辑 inside it cancels it.
        await hostRoom.reviseReadyPrompt('月球上的狗', OPENING_PROMPTS[0], { armsCountdown: true });
        await Promise.all(rooms.map((room) => room.expectDrawingStep(2, RELAY_STEP_COUNT)));
      });

      await test.step('exercise all tools and upload every first drawing', async () => {
        await Promise.all(rooms.map((room) => room.expectTaskFitsViewport('drawing')));
        await hostRoom.exerciseDrawingTools(2, RELAY_STEP_COUNT);
        for (let playerIndex = 1; playerIndex < PLAYER_COUNT; playerIndex += 1) {
          await rooms[playerIndex]!.drawStroke(playerIndex);
        }
        for (const [playerIndex, viewport] of ['desktop', 'mobile', 'small'].entries()) {
          await rooms[playerIndex]!.exerciseColorPicker();
          await test.info().attach(`pictionary-drawing-${viewport}`, {
            body: await fixture.pages[playerIndex]!.screenshot(),
            contentType: 'image/png',
          });
          const playerPage = fixture.pages[playerIndex]!;
          await playerPage.getByTestId(TESTIDS.drawingToolbarColorButton).click();
          await test.info().attach(`pictionary-presets-${viewport}`, {
            body: await playerPage.screenshot(),
            contentType: 'image/png',
          });
          await playerPage.getByTestId(TESTIDS.drawingToolbarCustomColorButton).click();
          await test.info().attach(`pictionary-colors-${viewport}`, {
            body: await playerPage.screenshot(),
            contentType: 'image/png',
          });
          await playerPage.getByTestId(TESTIDS.drawingToolbarPanelCloseButton).click();
        }
        const refreshingPage = fixture.pages[1]!;
        const pngRoute = /\/submissions\/[^/?]+(?:\?.*)?$/;
        let interruptedUrl = '';
        let hasLostResponse = false;
        // If recovery is the last commit, its broadcast can unmount the stage and abort
        // the browser response before Playwright sees the 200. Let the lost reply land last.
        const recovered = Promise.withResolvers<void>();
        await refreshingPage.route(pngRoute, async (route) => {
          interruptedUrl = route.request().url();
          await route.abort('failed');
        });
        await fixture.pages[2]!.route(
          pngRoute,
          async (route) => {
            await recovered.promise;
            const response = await route.fetch();
            expect(response.status()).toBe(200);
            hasLostResponse = true;
            await route.abort('failed');
          },
          { times: 1 },
        );
        await Promise.all(rooms.map((room) => room.completeDrawingEditing()));
        await expect(refreshingPage.getByTestId(TESTIDS.pictionaryWaitingCard)).toContainText(
          '发送暂未成功，正在自动重试',
          { timeout: COLLECTION_UPLOAD_RETRIES_EXHAUSTED_MS },
        );
        expect(interruptedUrl).not.toBe('');
        const pendingDrawings = () =>
          refreshingPage.evaluate(
            () =>
              new Promise<number>((resolve, reject) => {
                const open = indexedDB.open('pictionary-final-drawings');
                open.onerror = () =>
                  reject(open.error ?? new Error('Drawing database unavailable'));
                open.onsuccess = () => {
                  const db = open.result;
                  const count = db.transaction('deliveries').objectStore('deliveries').count();
                  count.onerror = () =>
                    reject(count.error ?? new Error('Counting deliveries failed'));
                  count.onsuccess = () => resolve(count.result);
                  db.close();
                };
              }),
          );
        expect(await pendingDrawings()).toBe(1);
        await Promise.all([
          refreshingPage.waitForResponse(
            (response) =>
              response.url() === interruptedUrl &&
              response.request().method() === 'PUT' &&
              response.ok(),
          ),
          refreshingPage
            .reload({ waitUntil: 'commit' })
            .then(() => refreshingPage.unroute(pngRoute)),
        ]).finally(() => recovered.resolve());
        await rooms[1]!.waitForReady('other');
        await Promise.all(rooms.map((room) => room.expectGuessStep(3, RELAY_STEP_COUNT)));
        await expect.poll(pendingDrawings).toBe(0);
        expect(hasLostResponse).toBe(true);
      });

      for (const [guessIndex, guesses] of GUESS_SUBMISSIONS.entries()) {
        const guessStep = guessIndex * 2 + 3;
        const drawingStep = guessStep + 1;
        await test.step(`complete guess and drawing stages ${guessStep}-${drawingStep}`, async () => {
          await Promise.all(rooms.map((room) => room.expectGuessStep(guessStep, RELAY_STEP_COUNT)));
          await Promise.all(rooms.map((room) => room.expectTaskFitsViewport('guess')));
          await fixture.pages[1]!.setViewportSize({ width: 390, height: 480 });
          await fixture.pages[1]!.getByTestId(TESTIDS.pictionaryTextInput).focus();
          await rooms[1]!.expectTaskFitsViewport('guess');
          await test.info().attach('pictionary-guess-reduced-viewport', {
            body: await fixture.pages[1]!.screenshot(),
            contentType: 'image/png',
          });
          await fixture.pages[1]!.setViewportSize({ width: 390, height: 844 });
          if (guessIndex === 0) await rooms[1]!.expectFullscreenDrawingPreview();
          await guessForEveryPlayer(rooms.slice(0, 3), guesses.slice(0, 3));
          // The guess step is untimed: the status bar carries no timer.
          await expect(hostPage.getByTestId(TESTIDS.roomStageTimer)).toHaveCount(0);
          const offlinePage = fixture.pages[3]!;
          // The last guess done arms the countdown; its author goes offline inside it.
          await rooms[3]!.completeGuessEditing(guesses[3]);
          await offlinePage.context().setOffline(true);
          // A short window: the countdown is the sentence beside the host's key.
          await expect(hostRoom.readyCountdown()).toContainText('秒后交稿');
          const hostWaitingCard = hostPage.getByTestId(TESTIDS.pictionaryWaitingCard);
          await expect(hostWaitingCard).toBeVisible({ timeout: READY_COUNTDOWN_COLLECTION_MS });
          await expect(hostWaitingCard).toContainText('你的内容已处理，正在等待其他玩家');
          await expect(hostPage.getByTestId(TESTIDS.pictionaryGalleryAlbum)).toHaveCount(0);
          await offlinePage.context().setOffline(false);
          await Promise.all(
            rooms.map((room) => room.expectDrawingStep(drawingStep, RELAY_STEP_COUNT)),
          );
          for (const room of rooms.slice(0, 3)) {
            await room.drawStroke(PLAYER_COUNT);
            await room.completeDrawingEditing();
          }
          const failingPage = fixture.pages[3]!;
          let failedUploads = 0;
          await failingPage.route('**/submissions/**', async (route) => {
            failedUploads += 1;
            await route.abort('failed');
          });
          await rooms[3]!.drawStroke(PLAYER_COUNT);
          await rooms[3]!.completeDrawingEditing();
          await expect(failingPage.getByTestId(TESTIDS.pictionaryWaitingCard)).toContainText(
            '发送暂未成功，正在自动重试',
            // The last drawing done arms the countdown; its collection then asks this page for
            // its drawing, whose upload keeps failing.
            { timeout: COLLECTION_UPLOAD_RETRIES_EXHAUSTED_MS },
          );
          await expect
            .poll(() => failedUploads, { timeout: UPLOAD_RETRIES_EXHAUSTED_MS })
            .toBeGreaterThanOrEqual(FETCH_RETRY_COUNT + 1);
          // Only the collecting host's own waiting state: the host is still in settling.
          await expect(hostWaitingCard).toHaveAttribute('data-tone', 'success');
          await expect(hostWaitingCard).toContainText('你的内容已处理，正在等待其他玩家');
          await expect(hostPage.getByTestId(TESTIDS.pictionaryGalleryAlbum)).toHaveCount(0);
          await failingPage.unroute('**/submissions/**');
        });
      }

      await Promise.all(rooms.map((room) => room.expectGallery()));

      await test.step('keep every player on the authoritative gallery cursor', async () => {
        await expectGalleryPositionForEveryPlayer(rooms, 1, 1);
        const collectedGuesses: string[] = [];
        const playbackToggle = hostPage.getByTestId(TESTIDS.galleryTogglePlayButton);

        for (
          let globalEntryIndex = 1;
          globalEntryIndex < TOTAL_GALLERY_ENTRIES;
          globalEntryIndex += 1
        ) {
          const chain = Math.floor(globalEntryIndex / RELAY_STEP_COUNT) + 1;
          const entry = (globalEntryIndex % RELAY_STEP_COUNT) + 1;
          if (entry === 1) await hostRoom.advanceGallery();
          // Server-timed: playback reveals the next entry, the album's last one included, one
          // gallery item duration after the previous resume.
          await expect(hostPage.getByTestId(TESTIDS.pictionaryGalleryEntry)).toHaveCount(entry, {
            timeout: deadlineAdvanceMs(DEFAULT_PICTIONARY_CONFIG.galleryItemDurationSeconds),
          });
          if (entry < RELAY_STEP_COUNT) {
            await expect(playbackToggle).toHaveText('暂停');
            const paused = await awaitCommit(hostPage, 'pictionary.gallery.pause', playbackToggle);
            await expect(playbackToggle, paused.uiMessage('the play key shown')).toHaveText('播放');
          }
          await expectGalleryPositionForEveryPlayer(rooms, chain, entry);
          if (entry === RELAY_STEP_COUNT) {
            await expect(
              hostPage.getByTestId(TESTIDS.pictionaryGalleryAdvanceButton),
            ).toHaveAccessibleName(chain === PLAYER_COUNT ? '结束揭晓' : '下一本');
            await expect(
              fixture.pages[1]!.getByTestId(TESTIDS.pictionaryGalleryViewerNotice),
            ).toHaveText('本册已揭晓，等待房主继续');
            if (chain === 1) {
              // The album end does not advance on its own: the cursor holds past one item
              // duration. The hold's length is the condition under test.
              const started = Date.now();
              await expect
                .poll(
                  async () => {
                    await expectGalleryPositionForEveryPlayer(rooms, chain, entry);
                    return Date.now() - started;
                  },
                  { timeout: PICTIONARY_ALBUM_END_HOLD_CAP_MS, intervals: [POLL_INTERVAL_MS] },
                )
                .toBeGreaterThan(PICTIONARY_ALBUM_END_HOLD_MS);
            }
          }
          if (entry === 3) collectedGuesses.push(await hostRoom.readLatestGalleryEntryText());
          if (entry % 2 === 0) {
            const image = hostPage
              .getByTestId(TESTIDS.pictionaryGalleryEntry)
              .last()
              .getByTestId(TESTIDS.pictionaryDrawingImage);
            await expect(image).toBeVisible();
            await expect
              .poll(() =>
                image.evaluate((element: HTMLImageElement) => {
                  if (!element.complete || element.naturalWidth === 0) return false;
                  const canvas = document.createElement('canvas');
                  canvas.width = element.naturalWidth;
                  canvas.height = element.naturalHeight;
                  const context = canvas.getContext('2d');
                  if (context === null) throw new Error('Canvas pixel check unavailable');
                  context.drawImage(element, 0, 0);
                  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                  return pixels.some((value, index) => index % 4 !== 3 && value < 240);
                }),
              )
              .toBe(true);
          }
          if (globalEntryIndex === 1) {
            await hostRoom.expectFullscreenDrawingPreview();
            for (const [playerIndex, viewport] of ['desktop', 'mobile'].entries()) {
              await test.info().attach(`pictionary-gallery-${viewport}`, {
                body: await fixture.pages[playerIndex]!.screenshot(),
                contentType: 'image/png',
              });
            }
          }
          if (globalEntryIndex === 2) {
            const rewindButton = hostPage.getByTestId(TESTIDS.galleryRewindButton);
            await expect(rewindButton).toHaveAccessibleName('上一项');
            await awaitCommit(hostPage, 'pictionary.gallery.rewind', rewindButton);
            await expectGalleryPositionForEveryPlayer(rooms, 1, 3);
            await hostRoom.advanceGallery();
            await expectGalleryPositionForEveryPlayer(rooms, 1, 3);
          }

          await expect
            .poll(async () => {
              const entryTexts = await Promise.all(
                rooms.map((room) => room.readLatestGalleryEntryText()),
              );
              return new Set(entryTexts).size;
            })
            .toBe(1);
          if (entry < RELAY_STEP_COUNT) {
            await expect(playbackToggle).toHaveText('播放');
            const resumed = await awaitCommit(
              hostPage,
              'pictionary.gallery.resume',
              playbackToggle,
            );
            await expect(playbackToggle, resumed.uiMessage('the pause key shown')).toHaveText(
              '暂停',
            );
          }
        }

        await hostRoom.advanceGallery();
        await Promise.all(rooms.map((room) => room.expectEnded()));
        expect(collectedGuesses.some((text) => text.includes(GUESS_SUBMISSIONS[0][0]))).toBe(true);
      });
      await test.step('export albums with rendered drawings on desktop and mobile', async () => {
        const roomCode = await hostRoom.getRoomCode();
        for (const [albumIndex, page] of fixture.pages.slice(0, 2).entries()) {
          // Each player browses to an album; its 「分享本篇画册」 opens the shared review at that album's page.
          const nextAlbumButton = page.getByTestId(
            TESTIDS.galleryPagerNextButton(TESTIDS.pictionaryStageFrame),
          );
          for (let skipped = 0; skipped < albumIndex; skipped += 1) {
            await nextAlbumButton.click();
          }
          await expect(page.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveText(
            `第 ${albumIndex + 1} / ${PLAYER_COUNT} 本画册`,
          );
          const shareButton = page.getByTestId(TESTIDS.pictionaryGalleryShareButton);
          await expect(shareButton).toHaveText('分享本篇画册');
          await shareButton.click();
          const review = page.getByTestId(TESTIDS.roomReviewDialog);
          await expect(review).toContainText(`第 ${albumIndex + 1} 篇 · `);
          await expect(review).toContainText('第 4 棒');
          const drawings = review.getByTestId(TESTIDS.roomReviewImage);
          await expect(drawings).toHaveCount(2);
          await expect
            .poll(() =>
              drawings.evaluateAll((images) =>
                images.every(
                  (image) =>
                    image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0,
                ),
              ),
            )
            .toBe(true);
          // 「仅分享本页」 appears once the background capture of the pages is ready.
          const png = await downloadReviewImage(
            page.getByTestId(TESTIDS.roomReviewSharePageButton),
            `pictionary-${roomCode}-1-p${albumIndex + 1}.png`,
          );
          const { width, height } = readPngSize(png);
          expect(height).toBeGreaterThan(width);
          await closeReviewDialog(page);
        }
      });
      await test.step('upload every album PNG for WeChat despite an unrelated pending image', async () => {
        await expectWeChatImageShare(
          hostPage,
          { testId: TESTIDS.pictionaryGalleryShareButton, label: '分享本篇画册' },
          PLAYER_COUNT,
        );
      });
    } finally {
      await closeAll(fixture);
    }
  });

  test('an untimed prompt step never closes on its own and restarting clears the unfinished round', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, 2);
    const hostPage = fixture.pages[0];
    const guestPage = fixture.pages[1]!;
    const hostRoom = new PictionaryRoomPage(hostPage);
    const guestRoom = new PictionaryRoomPage(guestPage);
    try {
      await guestPage.setViewportSize({ width: 390, height: 844 });
      await new HomePage(hostPage).clickCreateRoom('pictionary');
      const config = new PictionaryConfigPage(hostPage);
      await config.waitForCreateMode();
      await config.configureFourPlayerManualGame();
      await config.createRoom();
      await hostRoom.waitForReady('created');
      await hostRoom.seatAt(0);
      await guestRoom.joinViaCode(await hostRoom.getRoomCode());
      await guestRoom.seatAt(1);
      // `room.seat.fillBots` (roomSeatCommandClient.ts fillRoomSeatsWithBots).
      await hostRoom.clickRoomActionAndConfirm(
        TESTIDS.roomFillBotsButton,
        '填充机器人？',
        'room.seat.fillBots',
      );
      await hostRoom.startRound();
      const since = commandFramesOf(hostPage).mark();
      await hostPage.getByTestId(TESTIDS.pictionaryTextInput).fill('保留的原始题目');
      await guestRoom.completePromptEditing(OPENING_PROMPTS[1]);
      // Untimed: with seats still editing nothing arms the countdown and nothing is collected.
      // The hold's length is the condition under test.
      await hostPage.waitForTimeout(UNTIMED_STEP_HOLD_MS);
      await Promise.all([
        hostRoom.expectPromptStep(1, RELAY_STEP_COUNT),
        guestRoom.expectPromptStep(1, RELAY_STEP_COUNT),
      ]);
      await expect(hostPage.getByTestId(TESTIDS.pictionaryTextInput)).toHaveValue('保留的原始题目');
      await expect(guestRoom.readyCountdown()).toHaveCount(0);
      expect(
        commandFramesOf(hostPage)
          .commands()
          .filter(
            (item) =>
              item.seq > since.seq &&
              ['pictionary.text.submit', 'pictionary.task.empty.submit'].includes(item.commandType),
          ),
      ).toEqual([]);
      // `pictionary.game.restart` (usePictionaryRoomState.ts restartRound).
      await hostRoom.expectPhase('lobby', await hostRoom.restart());
      await guestRoom.expectPhase('lobby', BROADCAST_SETTLE_MS);
      for (const page of fixture.pages) {
        await expect(page.getByTestId(TESTIDS.pictionaryTextInput)).toHaveCount(0);
      }
      await hostRoom.expectSeatCount(PLAYER_COUNT);
      await hostRoom.startRound();
      await Promise.all([
        hostRoom.expectPromptStep(1, RELAY_STEP_COUNT),
        guestRoom.expectPromptStep(1, RELAY_STEP_COUNT),
      ]);
      await expect(hostPage.getByTestId(TESTIDS.pictionaryTextInput)).toHaveValue('');
      await expect(guestPage.getByTestId(TESTIDS.pictionaryTextInput)).toHaveValue('');
    } finally {
      await closeAll(fixture);
    }
  });

  // The deadline crossed is the settle countdown the last prompt marked done arms.
  definePhaseExpiryTests({
    gameType: 'pictionary',
    playerCount: PLAYER_COUNT,
    deadlineSeconds: SETTLE_COUNTDOWN_SECONDS,
    collectsFinalInputs: true,
    reachDeadlineStep: async (fixture) => {
      await reachPromptStep(fixture);
      await promptForEveryPlayer(
        fixture.pages.slice(0, -1).map((page) => new PictionaryRoomPage(page)),
        OPENING_PROMPTS,
      );
    },
    armDeadline: {
      pageIndex: PLAYER_COUNT - 1,
      arm: async (fixture) => {
        await new PictionaryRoomPage(fixture.pages[PLAYER_COUNT - 1]!).completePromptEditing(
          OPENING_PROMPTS[PLAYER_COUNT - 1]!,
        );
      },
    },
    expectAdvanced: expectExpiryDrawingStep,
  });
});
