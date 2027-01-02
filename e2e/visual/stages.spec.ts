import { type Page } from '@playwright/test';

import type { DrawbluffScreen } from '../../packages/web/preview/drawbluffScenes';
import { roomReference } from '../../packages/web/preview/roomReferences';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { startRoomCreation } from '../helpers/home';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';
import {
  expectBookmarkToggle,
  expectDrawingsDecoded,
  expectPage,
  expectPagePressed,
  isFoldOpen,
  test,
} from './capture';
import { drawbluffPlan, enterDrawbluffScene } from './previewProjection';
import { enterWerewolfFixtureRoom } from './roomFlows';
import { enterFixtureRoom } from './roomScene';

/** 画里有话's stage screens at 390px from the Playground catalogue. */
test.describe('Visual — drawbluff stages', { tag: '@owner:drawbluff' }, () => {
  const screens: readonly {
    readonly screen: DrawbluffScreen;
    readonly ready: string;
    readonly drawings: number;
  }[] = [
    { screen: 'lobby', ready: TESTIDS.roomGameSummaryTitle, drawings: 0 },
    { screen: 'dealing', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'deal-failed', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'word-select', ready: TESTIDS.drawbluffWordSelectTask, drawings: 0 },
    { screen: 'word-select-spectator', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'word-chosen', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'drawing', ready: TESTIDS.drawbluffDrawingTask, drawings: 0 },
    { screen: 'drawn', ready: TESTIDS.drawbluffWaitingCard, drawings: 0 },
    { screen: 'answer', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'answer-partial', ready: TESTIDS.workCollection, drawings: 0 },
    { screen: 'reveal-shared', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'answer-submitted', ready: TESTIDS.drawbluffAnswerSubmitted, drawings: 1 },
    { screen: 'answer-artist', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'answer-spectator', ready: TESTIDS.drawbluffAnswerTask, drawings: 1 },
    { screen: 'vote-long', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-15', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-artist', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'vote-spectator', ready: TESTIDS.drawbluffVoteTask, drawings: 1 },
    { screen: 'reveal-host', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-player', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-15', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'reveal-long', ready: TESTIDS.drawbluffReveal, drawings: 1 },
    { screen: 'ended', ready: TESTIDS.drawbluffEnded, drawings: 0 },
  ];

  /** Enter the scene with the drawing served and decoded. */
  async function enterDrawbluffScreen(
    page: Page,
    playground: string,
    screen: DrawbluffScreen,
    ready: string,
    drawings: number,
  ): Promise<void> {
    await enterDrawbluffScene(page, playground, screen);
    await expect(page.getByTestId(ready)).toBeVisible();
    await expect(page.getByTestId(TESTIDS.drawbluffPictureImage)).toHaveCount(drawings);
    for (const image of await page.getByTestId(TESTIDS.drawbluffPictureImage).all()) {
      await expect
        .poll(() =>
          image.evaluate(
            (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
          ),
        )
        .toBe(true);
    }
  }

  for (const { screen, ready, drawings } of screens) {
    test(`drawbluff ${screen}`, drawbluffPlan(screen), async ({ page, playground }) => {
      await enterDrawbluffScreen(page, playground, screen, ready, drawings);
      await expectPage(page, `drawbluff-${screen}`, { avatars: true });
      if (screen === 'lobby') await expectBookmarkToggle(page, true);
      if (screen === 'lobby') {
        // Both pairs stack together; the full-width adult setting stays inline.
        const summary = page.getByTestId(TESTIDS.roomGameSummary);
        for (const width of [520, 360, 520]) {
          await page.setViewportSize({ width, height: 844 });
          await expect
            .poll(() =>
              summary.evaluate((root) =>
                Array.from(root.querySelectorAll('dd'), (value) => {
                  const label = value.previousElementSibling?.lastChild;
                  if (!label) throw new Error('Missing setting label');
                  const range = document.createRange();
                  range.selectNodeContents(label);
                  const text = range.getBoundingClientRect();
                  const amount = value.getBoundingClientRect();
                  if (amount.top > (text.top + text.bottom) / 2) return 'below';
                  return amount.left > text.right ? 'inline' : 'overlap';
                }),
              ),
            )
            .toEqual(
              width === 360
                ? ['below', 'below', 'below', 'below', 'inline']
                : Array(5).fill('inline'),
            );
        }
      }
      if (screen === 'answer-submitted') {
        await page.getByTestId(TESTIDS.drawbluffAnswerEdit).click();
        await expect(page.getByTestId(TESTIDS.drawbluffAnswerInput)).toHaveValue('一只在跳绳的猫');
        await expect(page.getByTestId(TESTIDS.drawbluffAnswerSubmit)).toHaveText('完成编辑');
      }
    });
  }

  // Six players, a choice picked and not yet confirmed.
  test('drawbluff vote, picked', drawbluffPlan('vote'), async ({ page, playground }) => {
    await enterDrawbluffScreen(page, playground, 'vote', TESTIDS.drawbluffVoteTask, 1);
    const choice = page.getByTestId(TESTIDS.drawbluffVoteChoice).filter({ hasText: /^假答案3$/ });
    await choice.click();
    await expect(choice).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.move(0, 0);
    await expectPage(page, 'drawbluff-vote', { avatars: true });
  });

  test(
    'drawbluff answer collection',
    drawbluffPlan('answer-collecting'),
    async ({ page, playground }) => {
      await enterDrawbluffScene(page, playground, 'answer-collecting');
      await expect(page.getByTestId(TESTIDS.workCollection)).toContainText('已收 0/5 份');
      await page.mouse.move(0, 0);
      await expectPage(page, 'drawbluff-answer-collecting', { avatars: true });
    },
  );

  // The drawing fails to load: the frame holds the failure and its retry key.
  test(
    'drawbluff answer, drawing failed',
    drawbluffPlan('answer-drawing-failed'),
    async ({ page, playground }) => {
      await enterDrawbluffScene(page, playground, 'answer-drawing-failed');
      await expect(page.getByTestId(TESTIDS.drawbluffPictureRetry)).toHaveText('重试');
      await expectPage(page, 'drawbluff-answer-drawing-failed', { avatars: true });
    },
  );

  // The roster sheet while answers are written: grouped, the artist without a status word.
  test(
    'drawbluff roster sheet',
    drawbluffPlan('answer', 'roster-sheet'),
    async ({ page, playground }) => {
      await enterDrawbluffScreen(page, playground, 'answer', TESTIDS.drawbluffAnswerTask, 1);
      await page.getByTestId(TESTIDS.roomStageRosterChip).click();
      await expect(page.getByTestId(TESTIDS.roomStageRosterSheet)).toBeVisible();
      await expectPage(page, 'drawbluff-roster-sheet', { avatars: true });
    },
  );
});

/** The relay games' stage screens at 390px, the host's view, from engine-played fixtures. */
test.describe('Visual — relay stages', () => {
  const pictionaryScreens = [
    { screen: 'prompt', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: true },
    { screen: 'prompt-ready', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: false },
    { screen: 'collecting', ready: TESTIDS.workCollection, drawings: 0, randomInput: false },
    { screen: 'draw', ready: TESTIDS.pictionaryDrawingCanvas, drawings: 0, randomInput: false },
    { screen: 'guess', ready: TESTIDS.pictionaryTextInput, drawings: 1, randomInput: false },
    { screen: 'guess-missed', ready: TESTIDS.pictionaryTextInput, drawings: 0, randomInput: true },
    { screen: 'transition', ready: TESTIDS.pictionaryStageFrame, drawings: 0, randomInput: false },
    {
      screen: 'transition-last',
      ready: TESTIDS.pictionaryStageFrame,
      drawings: 0,
      randomInput: false,
    },
    { screen: 'gallery', ready: TESTIDS.pictionaryGalleryAlbum, drawings: 1, randomInput: false },
    { screen: 'ended', ready: TESTIDS.pictionaryGalleryAlbum, drawings: 2, randomInput: false },
  ] as const;
  for (const { screen, ready, drawings, randomInput } of pictionaryScreens) {
    test(`pictionary ${screen}`, { tag: '@owner:pictionary' }, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'pictionary', roomReference('pictionary', `ref-${screen}`));
      await expect(page.getByTestId(ready)).toBeVisible();
      await expect(page.getByTestId(TESTIDS.pictionaryDrawingImage)).toHaveCount(drawings);
      if (screen === 'prompt-ready')
        await expect(page.getByTestId(TESTIDS.pictionaryTextInput)).toHaveValue('第1棒·阿杰的文字');
      await expectDrawingsDecoded(page);
      await expectPage(page, `pictionary-${screen}`, {
        avatars: true,
        // The opening and free-choice prompts draw their placeholder example at random.
        mask: randomInput ? [page.getByTestId(TESTIDS.pictionaryTextInput)] : [],
      });
    });
  }

  const storyRelayScreens = [
    { screen: 'write-open', ready: TESTIDS.storyRelayEditor },
    { screen: 'write-ending', ready: TESTIDS.storyRelayEditor },
    { screen: 'write-ready', ready: TESTIDS.storyRelayReady },
    { screen: 'collecting', ready: TESTIDS.workCollection },
    { screen: 'transition', ready: TESTIDS.storyRelayStage },
    { screen: 'transition-last', ready: TESTIDS.storyRelayStage },
    { screen: 'gallery', ready: TESTIDS.storyRelayGallery },
    { screen: 'ended', ready: TESTIDS.storyRelayGallery },
  ] as const;
  for (const { screen, ready } of storyRelayScreens) {
    test(`storyrelay ${screen}`, { tag: '@owner:storyrelay' }, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'storyrelay', roomReference('storyrelay', `ref-${screen}`));
      await expect(page.getByTestId(ready)).toBeVisible();
      if (screen === 'write-ready')
        await expect(page.getByTestId(TESTIDS.storyRelayEditor)).toHaveValue(
          '第2棒·阿杰写下的段落',
        );
      await expectPage(page, `storyrelay-${screen}`, { avatars: true });
    });
  }
});

/**
 * Folds where they are used, at 390px: the panel folds of game stages and panels (状态词 right after
 * the label), the link fold at a card's foot (a chevron after the label), the header folds of cards and their exclusive groups.
 */
test.describe('Visual — folds at their call sites', () => {
  test(
    'decrypto clue check, folded, pressed and opened',
    { tag: '@owner:decrypto' },
    async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'decrypto', roomReference('decrypto', 'ref-result'));
      const summary = page.getByTestId(TESTIDS.disclosureSummary).first();
      await expect(summary).toContainText('看每条线索对错');
      await expectPage(page, 'decrypto-clue-check-folded', { avatars: true });
      await summary.hover();
      await page.mouse.down();
      await expectPage(page, 'decrypto-clue-check-pressed', { avatars: true });
      await page.mouse.up();
      await expect.poll(() => isFoldOpen(summary)).toBe(true);
      await page.mouse.move(0, 0);
      await expectPage(page, 'decrypto-clue-check-opened', { avatars: true });
    },
  );

  test(
    'story relay previous passage, opened and folded with its tail',
    { tag: '@owner:storyrelay' },
    async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'storyrelay', roomReference('storyrelay', 'ref-second'));
      const summary = page.getByTestId(TESTIDS.disclosureSummary).first();
      await expect(summary).toContainText('上一段');
      await expect.poll(() => isFoldOpen(summary)).toBe(true);
      await expectPage(page, 'storyrelay-previous-opened', { avatars: true });
      await summary.click();
      await expect.poll(() => isFoldOpen(summary)).toBe(false);
      await page.mouse.move(0, 0);
      await expectPage(page, 'storyrelay-previous-folded', { avatars: true });
    },
  );

  test(
    'avalon stats in the player profile, folded and opened',
    { tag: '@owner:avalon' },
    async ({ app }) => {
      const { page } = app;
      // Fixed stats in place of the signed-in user's real (empty) record.
      await page.route(/\/api\/games\/avalon\/users\/[^/]+\/stats$/, (route) =>
        route.fulfill({
          json: {
            gameType: 'avalon',
            gamesPlayed: 12,
            roles: [
              { role: 'merlin', gamesPlayed: 3, wins: 2 },
              { role: 'loyalServant', gamesPlayed: 5, wins: 3 },
              { role: 'assassin', gamesPlayed: 4, wins: 1 },
            ],
          },
        }),
      );
      // A seat opens its player's profile only in the lobby: take a seat in a real lobby, open it.
      await new HomePage(page).clickCreateRoom('avalon');
      await page.getByTestId(TESTIDS.gameConfigSubmit('avalon')).click();
      const room = new RoomPage(page);
      await room.waitForReady('created');
      await room.seatAt(0);
      await room.getSeatTile(0).click();
      const card = page.getByTestId(TESTIDS.playerProfileCard);
      await expect(card).toBeVisible();
      const summary = card.getByTestId(TESTIDS.disclosureSummary);
      await expect(summary).toContainText('各身份胜率');
      await page.mouse.move(0, 0);
      await expectPage(page, 'avalon-stats-folded', { avatars: true });
      // The history entry, a text link at the stats heading's end, held down.
      await expectPagePressed(
        page,
        'avalon-stats-history-pressed',
        `[data-press][data-testid="${TESTIDS.playerProfileHistoryButton}"]`,
        { avatars: true },
      );
      await page.mouse.move(0, 0);
      await summary.click();
      await expect.poll(() => isFoldOpen(summary)).toBe(true);
      await page.mouse.move(0, 0);
      await expectPage(page, 'avalon-stats-opened', { avatars: true });
    },
  );

  test(
    'avalon record, a rejected proposal folded and opened',
    { tag: '@owner:avalon' },
    async ({ app }) => {
      const { page } = app;
      const room = await enterFixtureRoom(page, 'avalon', roomReference('avalon', 'ref-rejected'));
      await room.clickRoomAction(TESTIDS.avalonHistoryButton);
      await expect(page.getByTestId(TESTIDS.avalonHistoryOverlay)).toBeVisible();
      const head = page.getByTestId(TESTIDS.avalonHistoryProposalToggle(2, 1));
      await expect(head).toBeVisible();
      await page.mouse.move(0, 0);
      await expectPage(page, 'avalon-record-rejected-folded', { avatars: true });
      await head.click();
      await expect.poll(() => isFoldOpen(head)).toBe(true);
      // The record is a partly open sheet: bring the opened fold (its details element) into its body.
      await head.evaluate((summary) => {
        const fold = summary.parentElement;
        if (fold === null) throw new Error('[FAIL-FAST] The proposal fold has no details element');
        fold.scrollIntoView({ block: 'nearest' });
      });
      await page.mouse.move(0, 0);
      await expectPage(page, 'avalon-record-rejected-opened', { avatars: true });
    },
  );

  test(
    'werewolf board picker, one card open at a time',
    { tag: '@owner:werewolf' },
    async ({ app }) => {
      const { page } = app;
      await startRoomCreation(page, 'werewolf');
      const boardPicker = new BoardPickerPage(page);
      await boardPicker.waitForReady();
      const first = page.getByTestId(TESTIDS.boardCardHeader('预女猎白'));
      const second = page.getByTestId(TESTIDS.boardCardHeader('狼王守卫'));
      await first.click();
      await expect.poll(() => isFoldOpen(first)).toBe(true);
      await second.click();
      await expect.poll(() => isFoldOpen(second)).toBe(true);
      // The list keeps one card open: opening the second closed the first.
      await expect.poll(() => isFoldOpen(first)).toBe(false);
      await page.mouse.move(0, 0);
      await expectPage(page, 'werewolf-board-picker-card-open');
    },
  );

  test(
    'werewolf board picker, every category, the open card kept',
    { tag: '@owner:werewolf' },
    async ({ app }) => {
      const { page } = app;
      await startRoomCreation(page, 'werewolf');
      const boardPicker = new BoardPickerPage(page);
      await boardPicker.waitForReady();
      const classicCard = page.getByTestId(TESTIDS.boardCardHeader('预女猎白'));
      await classicCard.click();
      await expect.poll(() => isFoldOpen(classicCard)).toBe(true);
      // Folded cards name the key roles on one row with 「+N」 for the rest (boards of six special
      // roles or more sit under 特色 and 多方).
      for (const category of ['advanced', 'special', 'thirdParty']) {
        await page.getByTestId(TESTIDS.boardPickerCategoryTab(category)).click();
        await page.mouse.move(0, 0);
        await expectPage(page, `werewolf-board-picker-${category}`);
      }
      // The open card outlives the tab switch that unmounted it.
      await page.getByTestId(TESTIDS.boardPickerCategoryTab('classic')).click();
      await expect.poll(() => isFoldOpen(classicCard)).toBe(true);
    },
  );

  test(
    'werewolf board suggestions, the first open, then the second',
    { tag: '@owner:werewolf' },
    async ({ app }) => {
      const { page } = app;
      await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-nomination'));
      await new RoomPage(page).clickRoomAction(TESTIDS.boardNominationListButton);
      const first = page.getByTestId(TESTIDS.boardNominationCardHeader('u1'));
      const second = page.getByTestId(TESTIDS.boardNominationCardHeader('u2'));
      await expect.poll(() => isFoldOpen(first)).toBe(true);
      await page.mouse.move(0, 0);
      await expectPage(page, 'werewolf-board-suggestions', { avatars: true });
      await second.click();
      await expect.poll(() => isFoldOpen(second)).toBe(true);
      await expect.poll(() => isFoldOpen(first)).toBe(false);
      await page.mouse.move(0, 0);
      await expectPage(page, 'werewolf-board-suggestions-second', { avatars: true });
    },
  );
});
