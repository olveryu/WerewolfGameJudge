/**
 * Browser acceptance for plain-text Story Relay, using only production room and writing controls.
 * Writing is untimed: a turn closes only once every seat is marked done and the shared 5 s settle
 * countdown has run out; then each client hands in its ready draft.
 */

import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  closeAll,
  createColdRoomContext,
  createPlayerContexts,
  expect,
  type MultiPlayerFixture,
  test,
} from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  READY_COUNTDOWN_COLLECTION_MS,
  RELAY_STEP_ADVANCE_MS,
  REVIEW_CAPTURE_TIMEOUT_MS,
  SETTLE_COUNTDOWN_SECONDS,
  UNTIMED_STEP_HOLD_MS,
} from '../helpers/budgets';
import { awaitCommit, commandFramesOf, type CommitReceipt } from '../helpers/command-frames';
import {
  closeReviewDialog,
  downloadReviewImage,
  expectWeChatImageShare,
  readPngSize,
} from '../helpers/image-sharing';
import { definePhaseExpiryTests } from '../helpers/phase-expiry';
import { confirmPrompt } from '../helpers/prompts';
import { freezeEditor, openRelayEditor } from '../helpers/relay-editor';
import { setPageHidden } from '../helpers/resilience';
import { waitForRoomScreenReady } from '../helpers/waits';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

test.setTimeout(180_000);

const PLAYER_COUNT = 4;

/** The editor stays usable only if it keeps at least this share of the
 *  viewport height (measured healthy minimum is ~14%, across phases) —
 *  a relative floor, so it holds at any viewport size. */
const MIN_EDITOR_VIEWPORT_FRACTION = 0.1;

/** Configure a four-player room with no transition and wait for the created room. */
async function createRoom(page: Page): Promise<RoomPage> {
  await new HomePage(page).clickCreateRoom('storyrelay');
  await expect(page.getByTestId(TESTIDS.gameConfigScreenRoot('storyrelay'))).toBeVisible();
  const decrementPlayers = page.getByTestId(
    TESTIDS.gameConfigFieldDecrement('storyrelay', 'numberOfPlayers'),
  );
  await expect(decrementPlayers).toHaveAccessibleName('减少人数');
  await decrementPlayers.click();
  await decrementPlayers.click();
  await page
    .getByTestId(TESTIDS.gameConfigFieldOption('storyrelay', 'transitionDurationSeconds', '0'))
    .click();
  await page.getByTestId(TESTIDS.gameConfigSubmit('storyrelay')).click();
  const room = new RoomPage(page);
  await room.waitForReady('created');
  return room;
}

/** Seat the host at 0 and every other page at its index through the room code. */
async function seatEveryPlayer(fixture: MultiPlayerFixture, room: RoomPage): Promise<string> {
  const code = await room.getRoomCode();
  await room.seatAt(0);
  for (const [seat, page] of fixture.pages.entries()) {
    if (seat === 0) continue;
    const joiner = new RoomPage(page);
    await joiner.joinViaCode(code);
    await joiner.seatAt(seat);
  }
  return code;
}

/** Start the round (`storyrelay.game.begin`, storyRelayRoomAdapter.ts) and return its receipt. */
async function startRound(room: RoomPage): Promise<CommitReceipt> {
  const begun = await room.clickRoomActionAndConfirm(
    TESTIDS.startGameButton,
    '开始游戏？',
    'storyrelay.game.begin',
  );
  return begun;
}

/** Toggle the own task's readiness (`storyrelay.task.ready.set`, StoryRelayTaskEditor.tsx). */
async function toggleReady(page: Page): Promise<CommitReceipt> {
  return awaitCommit(page, 'storyrelay.task.ready.set', page.getByTestId(TESTIDS.storyRelayReady));
}

async function expectFixedTask(page: Page): Promise<void> {
  await expect(page.getByTestId(TESTIDS.storyRelayEditor)).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId(TESTIDS.storyRelayReady)).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      page
        .getByTestId(TESTIDS.storyRelayTask)
        .evaluate((element) => element.scrollHeight - element.clientHeight),
    )
    .toBeLessThanOrEqual(1);
  await expect
    .poll(() =>
      page
        .getByTestId(TESTIDS.storyRelayEditor)
        .evaluate((element) => element.clientHeight / window.innerHeight),
    )
    .toBeGreaterThan(MIN_EDITOR_VIEWPORT_FRACTION);
  await expect
    .poll(() =>
      page
        .getByTestId(TESTIDS.storyRelayReady)
        .evaluate(
          (element) =>
            element.getBoundingClientRect().bottom -
            (window.visualViewport?.height ?? window.innerHeight),
        ),
    )
    .toBeLessThanOrEqual(1);
}

/**
 * Opens one story's page of the shared review from the gallery's 「分享本篇故事」 and exports
 * only that page: one PNG named after the story's page, its passages reaching the bottom.
 */
async function expectStoryImageExport(page: Page, roomCode: string, storyIndex: number) {
  const nextStory = page.getByTestId(TESTIDS.galleryPagerNextButton(TESTIDS.storyRelayGallery));
  for (let skipped = 0; skipped < storyIndex; skipped += 1) {
    await expect(nextStory).toHaveAccessibleName('下一篇故事');
    await nextStory.click();
  }
  // The page number lives only in the gallery eyebrow (the ended pager draws no position).
  await expect(page.getByTestId(TESTIDS.galleryAlbumEyebrow)).toHaveText(
    `第 ${storyIndex + 1} / 4 篇`,
  );
  const shareStory = page.getByTestId(TESTIDS.storyRelayGalleryShareButton);
  await expect(shareStory).toHaveText('分享本篇故事');
  await shareStory.click();
  const review = page.getByTestId(TESTIDS.roomReviewDialog);
  await expect(review).toContainText(`第 ${storyIndex + 1} 篇故事`);
  await expect(review).toContainText('第 4 棒 · ');
  await expect(review).toContainText('第4棒的故事');
  // 「仅分享本页」 appears once the background capture of the pages is ready.
  const sharePage = page.getByTestId(TESTIDS.roomReviewSharePageButton);
  await expect(sharePage).toHaveText('仅分享本页', { timeout: REVIEW_CAPTURE_TIMEOUT_MS });
  const png = await downloadReviewImage(
    sharePage,
    `storyrelay-${roomCode}-1-p${storyIndex + 1}.png`,
  );
  const { width, height } = readPngSize(png);
  expect(height).toBeGreaterThan(width);
  const hasTextAtBottom = await page.evaluate(
    async (dataUrl) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('Image pixel check unavailable');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(
        0,
        Math.floor(image.height * 0.75),
        image.width,
        Math.floor(image.height * 0.25),
      ).data;
      const background = pixels.slice(0, 3);
      return pixels.some(
        (value, offset) => offset % 4 < 3 && Math.abs(value - background[offset % 4]!) > 50,
      );
    },
    `data:image/png;base64,${png.toString('base64')}`,
  );
  expect(hasTextAtBottom).toBe(true);
  await closeReviewDialog(page);
}

test('a third host page finishes the bot after another page wins against a frozen editor', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, PLAYER_COUNT - 1);
  try {
    const blank = fixture.pages[0];
    const room = await createRoom(blank);
    await seatEveryPlayer(fixture, room);
    await room.clickRoomActionAndConfirm(
      TESTIDS.roomFillBotsButton,
      '填充机器人？',
      'room.seat.fillBots',
    );
    await startRound(room);
    const frozen = await openRelayEditor(blank);
    const winner = await openRelayEditor(blank);
    await frozen.editor.getByTestId(TESTIDS.storyRelayEditor).fill('冻结稿');
    await winner.editor.getByTestId(TESTIDS.storyRelayEditor).fill('先入册的正文');
    await blank.getByTestId(TESTIDS.roomStageRosterChip).click();
    await blank.getByTestId(TESTIDS.roomStageTakeOverButton(3)).click();
    await expect(blank.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
    await toggleReady(blank);
    await blank.getByTestId(TESTIDS.controlledSeatReleaseButton).click();
    await toggleReady(winner.editor);
    frozen.pause();
    const thaw = await freezeEditor(frozen.editor);
    winner.pause();
    // Stop the winner at the next blank probe so only the waiting page can send the bot.
    await winner.editor.evaluate(() => {
      const request = navigator.locks.request.bind(navigator.locks);
      Object.defineProperty(navigator.locks, 'request', {
        value: (name: string, options: LockOptions, run: LockGrantedCallback<unknown>) =>
          name.startsWith('relay-editor:') && options.mode !== 'shared'
            ? new Promise(() => {})
            : request(name, options, run),
      });
    });
    await Promise.all(fixture.pages.slice(1).map(toggleReady));
    await expect
      .poll(() =>
        blank.evaluate(async () =>
          (await navigator.locks.query()).pending?.some((lock) =>
            lock.name?.startsWith('relay-editor:'),
          ),
        ),
      )
      .toBe(true);
    const since = commandFramesOf(blank).mark();
    const written = commandFramesOf(winner.editor).mark();
    winner.resume();
    await awaitCommit(winner.editor, 'storyrelay.text.submit', {
      since: written,
      emitBudgetMs: RELAY_STEP_ADVANCE_MS,
    });
    await winner.editor.close();
    await awaitCommit(blank, 'storyrelay.task.empty.submit', {
      since,
      emitBudgetMs: RELAY_STEP_ADVANCE_MS,
    });
    await expectExpiryPreviousEntry(fixture, RELAY_STEP_ADVANCE_MS);
    await thaw();
    frozen.resume();
    await expect(frozen.editor.getByTestId(TESTIDS.storyRelayPreviousEntry)).toBeVisible();
  } finally {
    await closeAll(fixture);
  }
});

for (const mode of ['frozen', 'closed', 'cleared', 'competing'] as const) {
  test(`a sibling handles a ${mode} editor without Web Locks`, async ({ browser }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT, {
      onPageCreated: async (page, index) => {
        if (index === 0)
          await page
            .context()
            .addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
      },
    });
    try {
      const blank = fixture.pages[0];
      const room = await createRoom(blank);
      await seatEveryPlayer(fixture, room);
      await startRound(room);
      const sibling = await openRelayEditor(blank);
      const text = '第二个页面的故事';
      const first = '第一个页面的故事';
      if (mode === 'competing') await blank.getByTestId(TESTIDS.storyRelayEditor).fill(first);
      await sibling.editor.getByTestId(TESTIDS.storyRelayEditor).fill(text);
      if (mode === 'cleared') await sibling.editor.getByTestId(TESTIDS.storyRelayEditor).fill('');
      await toggleReady(sibling.editor);
      sibling.pause();
      const thaw = mode === 'frozen' ? await freezeEditor(sibling.editor) : null;
      await Promise.all(fixture.pages.slice(1).map(toggleReady));
      if (mode === 'frozen' || mode === 'closed') {
        // Collection starts once the countdown the last mark armed runs out.
        await expect(blank.getByTestId(TESTIDS.storyRelayWaitingCard)).toBeVisible({
          timeout: READY_COUNTDOWN_COLLECTION_MS,
        });
        if (thaw) {
          await blank.reload();
          await waitForRoomScreenReady(blank, { entry: 'other' });
          await expect(blank.getByTestId(TESTIDS.storyRelayWaitingCard)).toBeVisible();
          await thaw();
          sibling.resume();
        } else {
          await sibling.editor.close({ runBeforeUnload: false });
        }
      }
      await expectExpiryPreviousEntry(fixture, RELAY_STEP_ADVANCE_MS);
      if (mode === 'competing') {
        sibling.resume();
        await expect(sibling.editor.getByTestId(TESTIDS.storyRelayPreviousEntry)).toBeVisible();
      }
      const entries = await Promise.all(
        fixture.pages.map((page) => page.getByTestId(TESTIDS.storyRelayPreviousEntry).innerText()),
      );
      expect(entries.filter((entry) => entry.includes(text))).toHaveLength(
        mode === 'frozen' ? 1 : 0,
      );
      expect(entries.filter((entry) => entry.includes(first))).toHaveLength(
        mode === 'competing' ? 1 : 0,
      );
    } finally {
      await closeAll(fixture);
    }
  });
}

test('four humans write four turns without restoring unsubmitted input and reveal synchronized stories', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 4);
  const hostPage = fixture.pages[0];
  try {
    const room = await createRoom(hostPage);
    const code = await seatEveryPlayer(fixture, room);
    const spectator = await createColdRoomContext(browser, code);
    try {
      await fixture.pages[1]!.setViewportSize({ width: 390, height: 844 });
      await fixture.pages[2]!.setViewportSize({ width: 320, height: 640 });
      await startRound(room);
      for (let stepIndex = 0; stepIndex < PLAYER_COUNT; stepIndex += 1) {
        await test.step(`write and collect turn ${stepIndex + 1}`, async () => {
          for (const page of fixture.pages) {
            // Synced on the start receipt (turn 1) or the host's view of the closed turn.
            await expect(page.getByTestId(TESTIDS.storyRelayEditor)).toBeEditable({
              timeout: BROADCAST_SETTLE_MS,
            });
            await expect(page.getByTestId(TESTIDS.storyRelayEditor)).toHaveValue('');
            if (stepIndex === 0)
              await expect(page.getByTestId(TESTIDS.storyRelayPreviousEntry)).toHaveCount(0);
            else
              await expect(page.getByTestId(TESTIDS.storyRelayPreviousEntry)).toContainText(
                `第${stepIndex}棒的故事`,
              );
          }
          await expect(spectator.page.getByTestId(TESTIDS.storyRelayEditor)).toHaveCount(0);
          await expect(spectator.page.getByTestId(TESTIDS.storyRelayPreviousEntry)).toHaveCount(0);
          for (const [seat, page] of fixture.pages.entries())
            await page
              .getByTestId(TESTIDS.storyRelayEditor)
              .fill(` 第${stepIndex + 1}棒的故事，作者${seat}\n原始换行 ${'长正文'.repeat(100)}`);
          await Promise.all(fixture.pages.map(expectFixedTask));
          if (stepIndex === 0) {
            // Untimed: no status-bar timer, and with seats still writing nothing is collected.
            await expect(hostPage.getByTestId(TESTIDS.roomStageTimer)).toHaveCount(0);
            const ready = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.storyRelayEditor),
              ready.uiMessage('the editor locked while ready'),
            ).not.toBeEditable();
            await expect(hostPage.getByTestId(TESTIDS.storyRelayReadyStatus)).toBeVisible();
            await expect(hostPage.getByTestId(TESTIDS.roomReadySettleCountdown)).toHaveCount(0);
            // The hold's length is the condition under test: an untimed turn never closes on
            // its own while seats are still writing.
            await hostPage.waitForTimeout(UNTIMED_STEP_HOLD_MS);
            await expect(hostPage.getByTestId(TESTIDS.storyRelayPreviousEntry)).toHaveCount(0);
            await expect(fixture.pages[1]!.getByTestId(TESTIDS.storyRelayEditor)).toBeEditable();
            const unready = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.storyRelayEditor),
              unready.uiMessage('the editor unlocked again'),
            ).toBeEditable();
            // Every other seat done, the host's mark is the last: it arms the countdown beside
            // the key, and 继续编辑 inside it cancels it.
            await Promise.all(fixture.pages.slice(1).map(toggleReady));
            const armed = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.roomReadySettleCountdown),
              armed.uiMessage('the countdown armed'),
            ).toContainText(/^已全部完成，\d 秒后交稿$/);
            const cancelled = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.roomReadySettleCountdown),
              cancelled.uiMessage('the countdown cancelled'),
            ).toHaveCount(0);
            await expect(hostPage.getByTestId(TESTIDS.storyRelayEditor)).toBeEditable();
            // Return the other seats to writing, so the shared mark below readies everyone.
            await Promise.all(fixture.pages.slice(1).map(toggleReady));
            for (const [index, viewport] of ['desktop', 'mobile', 'small'].entries())
              await test.info().attach(`storyrelay-writing-${viewport}`, {
                body: await fixture.pages[index]!.screenshot(),
                contentType: 'image/png',
              });
          }
          if (stepIndex === 1) {
            const mobilePage = fixture.pages[1]!;
            await mobilePage.getByTestId(TESTIDS.storyRelayEditor).focus();
            await mobilePage.evaluate(() => {
              const viewport = window.visualViewport;
              if (viewport === null) throw new Error('Visual viewport missing');
              Object.defineProperty(viewport, 'height', { configurable: true, value: 480 });
              viewport.dispatchEvent(new Event('resize'));
            });
            await expectFixedTask(mobilePage);
            await mobilePage.screenshot({
              path: test.info().outputPath('storyrelay-keyboard.png'),
            });
            await mobilePage.evaluate(() => {
              const viewport = window.visualViewport;
              if (viewport === null) throw new Error('Visual viewport missing');
              Reflect.deleteProperty(viewport, 'height');
              viewport.dispatchEvent(new Event('resize'));
            });
            await fixture.pages[1]!.reload();
            await waitForRoomScreenReady(fixture.pages[1]!, { entry: 'other' });
            await expect(fixture.pages[1]!.getByTestId(TESTIDS.storyRelayEditor)).toHaveValue('');
            await fixture.pages[1]!.getByTestId(TESTIDS.storyRelayEditor).fill(
              ` 第2棒的故事，作者1\n原始换行 `,
            );
          }
          await Promise.all(fixture.pages.map(toggleReady));
          // Every seat done arms the countdown; the turn closes once it has collected every task.
          if (stepIndex < PLAYER_COUNT - 1)
            await expect(hostPage.getByTestId(TESTIDS.storyRelayPreviousEntry)).toContainText(
              `第${stepIndex + 1}棒的故事`,
              { timeout: RELAY_STEP_ADVANCE_MS },
            );
        });
      }
      for (const page of [...fixture.pages, spectator.page]) {
        await expect(page.getByTestId(TESTIDS.storyRelayGallery)).toBeVisible({
          timeout: RELAY_STEP_ADVANCE_MS,
        });
        await expect(page.getByTestId(TESTIDS.storyRelayEntry(0))).toBeVisible();
        await expect(page.getByTestId(TESTIDS.storyRelayEntry(1))).toHaveCount(0);
      }
      // PR-B G-2: while the host drives playback, everyone else is
      // told so in place of the host-only controls (same form as
      // Pictionary's spectator notice).
      for (const viewerPage of [fixture.pages[1]!, spectator.page]) {
        await expect(viewerPage.getByTestId(TESTIDS.storyRelayViewerNotice)).toHaveText(
          '全员正在观看同一篇故事',
        );
      }
      const advance = hostPage.getByTestId(TESTIDS.galleryAdvanceButton);
      await expect(advance).toHaveAccessibleName('下一项');
      // `storyrelay.gallery.advance` / `.rewind` / `.finish` (StoryRelayGallery.tsx controlKey).
      const advanced = await awaitCommit(hostPage, 'storyrelay.gallery.advance', advance);
      await expect(
        hostPage.getByTestId(TESTIDS.storyRelayEntry(1)),
        advanced.uiMessage('the second passage revealed'),
      ).toBeVisible();
      await expect(spectator.page.getByTestId(TESTIDS.storyRelayEntry(1))).toBeVisible({
        timeout: BROADCAST_SETTLE_MS,
      });
      const rewind = hostPage.getByTestId(TESTIDS.galleryRewindButton);
      await expect(rewind).toHaveAccessibleName('上一项');
      const rewound = await awaitCommit(hostPage, 'storyrelay.gallery.rewind', rewind);
      // Back on the first passage (`isFirst` disables 上一项); a revealed passage stays shown.
      await expect(
        rewind,
        rewound.uiMessage('the rewind key disabled at the first passage'),
      ).toBeDisabled();
      await expect(hostPage.getByTestId(TESTIDS.storyRelayEntry(1))).toBeVisible();
      const finish = hostPage.getByTestId(TESTIDS.galleryFinishButton);
      await expect(finish).toHaveText('全部揭晓');
      await finish.click();
      const finished = await confirmPrompt(hostPage, '全部揭晓？', 'storyrelay.gallery.finish');
      await expect(
        hostPage.getByTestId(TESTIDS.storyRelayEntry(3)),
        finished.uiMessage('every passage revealed'),
      ).toBeVisible();
      await expect(spectator.page.getByTestId(TESTIDS.storyRelayGalleryShareButton)).toHaveText(
        '分享本篇故事',
        { timeout: BROADCAST_SETTLE_MS },
      );
      // The ended gallery offers sharing only: no button is named for copying.
      const galleryButtonNames = await hostPage
        .getByTestId(TESTIDS.storyRelayGallery)
        .evaluate((gallery) =>
          [...gallery.querySelectorAll('button')].map(
            (button) => button.getAttribute('aria-label') ?? button.textContent ?? '',
          ),
        );
      expect(galleryButtonNames.filter((name) => name.includes('复制'))).toEqual([]);
      await expectStoryImageExport(hostPage, code, 0);
      await expectStoryImageExport(fixture.pages[1]!, code, 1);
      await test.step('upload every story PNG for WeChat despite an unrelated pending image', async () => {
        await expectWeChatImageShare(
          hostPage,
          { testId: TESTIDS.storyRelayGalleryShareButton, label: '分享本篇故事' },
          4,
        );
      });
      // `storyrelay.game.restart` (storyRelayRoomAdapter.ts).
      await room.expectPhase('lobby', await room.restart());
      const restartedRound = await startRound(room);
      await expect(
        hostPage.getByTestId(TESTIDS.storyRelayEditor),
        restartedRound.uiMessage('an empty editor'),
      ).toHaveValue('');
      await expect(hostPage.getByTestId(TESTIDS.storyRelayPreviousEntry)).toHaveCount(0);
    } finally {
      await spectator.context.close();
    }
  } finally {
    await closeAll(fixture);
  }
});

/** Start a four-player room and wait until every editor is open. */
async function reachWritingStep(fixture: MultiPlayerFixture): Promise<void> {
  const room = await createRoom(fixture.pages[0]);
  await seatEveryPlayer(fixture, room);
  await startRound(room);
  for (const page of fixture.pages)
    await expect(page.getByTestId(TESTIDS.storyRelayEditor)).toBeEditable({
      timeout: BROADCAST_SETTLE_MS,
    });
}

/** Every page shows the second turn's previous passage (blank when nobody wrote). */
async function expectExpiryPreviousEntry(
  fixture: MultiPlayerFixture,
  budgetMs: number,
): Promise<void> {
  for (const page of fixture.pages)
    await expect(page.getByTestId(TESTIDS.storyRelayPreviousEntry)).toBeVisible({
      timeout: budgetMs,
    });
}

const OFFLINE_DRAFT = '断线前的故事草稿';
/** The page whose draft survives the offline crossing; its mark done arms the countdown. */
const AUTHOR_PAGE = PLAYER_COUNT - 1;

/**
 * The deadline crossed is the settle countdown the last seat marked done arms; with transition 0
 * the crossing spans the countdown, the collection and the zero-second transition, and none has
 * a legitimate client sender.
 */
definePhaseExpiryTests({
  gameType: 'storyrelay',
  playerCount: PLAYER_COUNT,
  deadlineSeconds: SETTLE_COUNTDOWN_SECONDS,
  collectsFinalInputs: true,
  expectAdvanced: expectExpiryPreviousEntry,
  reachDeadlineStep: async (fixture) => {
    await reachWritingStep(fixture);
    // One author keeps a draft through a failed maintenance check on resume, before marking it
    // done (a done draft is locked, not handed in, until the countdown's collection).
    const authorPage = fixture.pages[AUTHOR_PAGE]!;
    await authorPage.getByTestId(TESTIDS.storyRelayEditor).fill(OFFLINE_DRAFT);
    let failedMaintenanceChecks = 0;
    await authorPage.route(
      '**/maintenance',
      async (route) => {
        failedMaintenanceChecks += 1;
        await route.abort('failed');
      },
      { times: 1 },
    );
    await setPageHidden(authorPage, true);
    await setPageHidden(authorPage, false);
    await expect.poll(() => failedMaintenanceChecks).toBe(1);
    await expect(authorPage.getByTestId(TESTIDS.storyRelayEditor)).toHaveValue(OFFLINE_DRAFT);
    await Promise.all(fixture.pages.filter((_, index) => index !== AUTHOR_PAGE).map(toggleReady));
  },
  armDeadline: {
    pageIndex: AUTHOR_PAGE,
    arm: async (fixture) => {
      const authorPage = fixture.pages[AUTHOR_PAGE]!;
      const armed = await toggleReady(authorPage);
      await expect(
        authorPage.getByTestId(TESTIDS.storyRelayEditor),
        armed.uiMessage('the draft locked'),
      ).toHaveValue(OFFLINE_DRAFT);
    },
  },
  afterOfflineAdvance: async (fixture) => {
    // Collection after reconnect submitted the retained draft: exactly one page inherits it.
    const previousEntries = await Promise.all(
      fixture.pages.map((page) => page.getByTestId(TESTIDS.storyRelayPreviousEntry).innerText()),
    );
    expect(previousEntries.filter((entry) => entry.includes(OFFLINE_DRAFT))).toHaveLength(1);
  },
});
