/** Browser acceptance for plain-text Story Relay, using only production room and writing controls. */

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
  DRAWGUESS_WORD_DEAL_MS,
  RELAY_STEP_ADVANCE_MS,
  REVIEW_CAPTURE_TIMEOUT_MS,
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
/** The writing deadline the phase-expiry scenarios cross (a `writingDurationSeconds` option). */
const EXPIRY_WRITING_DEADLINE_SECONDS = 45;

/** The editor stays usable only if it keeps at least this share of the
 *  viewport height (measured healthy minimum is ~14%, across phases) —
 *  a relative floor, so it holds at any viewport size. */
const MIN_EDITOR_VIEWPORT_FRACTION = 0.1;

/** Configure a four-player room with no transition and wait for the created room. */
async function createRoom(
  page: Page,
  writingDurationSeconds = 'unlimited',
  source: 'normal' | 'free' = 'free',
): Promise<RoomPage> {
  await new HomePage(page).clickCreateRoom('storyrelay');
  await expect(page.getByTestId(TESTIDS.gameConfigScreenRoot('storyrelay'))).toBeVisible();
  await expect(
    page.getByTestId(TESTIDS.gameConfigFieldOption('storyrelay', 'wordSource', 'normal')),
  ).toHaveAttribute('aria-checked', 'true');
  if (source === 'free')
    await page
      .getByTestId(TESTIDS.gameConfigFieldOption('storyrelay', 'wordSource', 'free'))
      .click();
  const decrementPlayers = page.getByTestId(
    TESTIDS.gameConfigFieldDecrement('storyrelay', 'numberOfPlayers'),
  );
  await expect(decrementPlayers).toHaveAccessibleName('减少人数');
  await decrementPlayers.click();
  await decrementPlayers.click();
  await page
    .getByTestId(
      TESTIDS.gameConfigFieldOption('storyrelay', 'writingDurationSeconds', writingDurationSeconds),
    )
    .click();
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
        await expect(blank.getByTestId(TESTIDS.storyRelayWaitingCard)).toBeVisible();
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

test('each writer chooses from a distinct hand and only the written opening passes on', async ({
  browser,
}) => {
  const fixture = await createPlayerContexts(browser, 4);
  try {
    const room = await createRoom(fixture.pages[0], 'unlimited', 'normal');
    await seatEveryPlayer(fixture, room);
    await startRound(room);
    const seen = new Set<string>();
    const openings = new Set<string>();
    for (const page of fixture.pages) {
      const first = page.getByTestId(TESTIDS.relayPromptOption(0));
      await expect(first).toBeVisible({ timeout: DRAWGUESS_WORD_DEAL_MS });
      for (const index of [0, 1, 2]) {
        const word = (await page.getByTestId(TESTIDS.relayPromptOption(index)).innerText()).trim();
        expect(word).not.toBe('');
        expect(seen.has(word)).toBe(false);
        seen.add(word);
      }
      await first.click();
      const opening = `昨天我看到了${(await first.innerText()).trim()}。`;
      openings.add(opening);
      await page.getByTestId(TESTIDS.storyRelayEditor).fill(opening);
    }
    await Promise.all(fixture.pages.map(toggleReady));
    for (const page of fixture.pages) {
      const previous = page.getByTestId(TESTIDS.storyRelayPreviousEntry);
      await expect(previous).toBeVisible({ timeout: RELAY_STEP_ADVANCE_MS });
      const previousText = await previous.innerText();
      const received = [...openings].find((opening) => previousText.includes(opening));
      if (received === undefined) throw new Error('Expected a distinct submitted opening');
      openings.delete(received);
      await expect(page.getByTestId(TESTIDS.relayPromptOption(0))).toHaveCount(0);
    }
  } finally {
    await closeAll(fixture);
  }
});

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
            if (stepIndex === PLAYER_COUNT - 1)
              await expect(page.getByTestId(TESTIDS.storyRelayTask)).toContainText(
                '这是最后一棒，请为故事写一个结尾。',
              );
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
              .fill(` 第${stepIndex + 1}棒的故事，作者${seat}\n原始换行 ${'长正文'.repeat(11)}`);
          await Promise.all(fixture.pages.map(expectFixedTask));
          if (stepIndex === 0) {
            const ready = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.storyRelayEditor),
              ready.uiMessage('the editor locked while ready'),
            ).not.toBeEditable();
            const unready = await toggleReady(hostPage);
            await expect(
              hostPage.getByTestId(TESTIDS.storyRelayEditor),
              unready.uiMessage('the editor unlocked again'),
            ).toBeEditable();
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
          // The turn closes on the server once every task is in.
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

/** Start a four-player room with the writing deadline and wait until every editor is open. */
async function reachExpiryWritingStep(fixture: MultiPlayerFixture): Promise<void> {
  const room = await createRoom(fixture.pages[0], String(EXPIRY_WRITING_DEADLINE_SECONDS));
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

/**
 * The writing deadline is crossed; with transition 0 the crossing spans the writing phase and
 * the zero-second transition, and neither has a legitimate client sender.
 */
definePhaseExpiryTests({
  gameType: 'storyrelay',
  playerCount: PLAYER_COUNT,
  deadlineSeconds: EXPIRY_WRITING_DEADLINE_SECONDS,
  collectsFinalInputs: true,
  reachDeadlineStep: reachExpiryWritingStep,
  expectAdvanced: expectExpiryPreviousEntry,
  beforeOffline: async (fixture) => {
    // One author keeps an unsubmitted draft through a failed maintenance check on resume.
    const authorPage = fixture.pages[3]!;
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
  },
  afterOfflineAdvance: async (fixture) => {
    // Collection after reconnect submitted the retained draft: exactly one page inherits it.
    const previousEntries = await Promise.all(
      fixture.pages.map((page) => page.getByTestId(TESTIDS.storyRelayPreviousEntry).innerText()),
    );
    expect(previousEntries.filter((entry) => entry.includes(OFFLINE_DRAFT))).toHaveLength(1);
  },
});
