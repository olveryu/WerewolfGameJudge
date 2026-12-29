/** Browser acceptance for DrawGuess setup, guessing and restarting in the same room. */

import { DRAWGUESS_WORD_SELECT_SECONDS } from '@game-judge/game-engine/games/drawguess/public';
import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import {
  closeAll,
  createPlayerContexts,
  expect,
  type MultiPlayerFixture,
  test,
} from '../fixtures/app.fixture';
import { BROADCAST_SETTLE_MS, DRAWGUESS_WORD_DEAL_MS } from '../helpers/budgets';
import { awaitCommit } from '../helpers/command-frames';
import { drawColorRows, expectColorRows } from '../helpers/drawing';
import { definePhaseExpiryTests } from '../helpers/phase-expiry';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { expectToast } from '../helpers/toasts';
import { waitForRoomScreenReady } from '../helpers/waits';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

test.setTimeout(180_000);

const PLAYER_COUNT = 4;
const WORD_SELECT_TITLE = '请选择本轮题目（3 选 1）';

/** Configure a four-player room from the create form and wait for the created room. */
async function createDrawGuessRoom(page: Page): Promise<RoomPage> {
  await new HomePage(page).clickCreateRoom('drawguess');
  await expect(page.getByTestId(TESTIDS.gameConfigScreenRoot('drawguess'))).toBeVisible();
  // Default 6 players; shrink to 4 for a compact room.
  const decrementPlayers = page.getByTestId(
    TESTIDS.gameConfigFieldDecrement('drawguess', 'numberOfPlayers'),
  );
  await expect(decrementPlayers).toHaveAccessibleName('减少人数');
  await decrementPlayers.click();
  await decrementPlayers.click();
  await expect(page.getByTestId(TESTIDS.gameConfigScreenRoot('drawguess'))).toContainText(
    '共 8 轮',
  );
  await page.getByTestId(TESTIDS.gameConfigSubmit('drawguess')).click();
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

/**
 * Start the game (`drawguess.game.begin`, drawGuessRoomAdapter.ts submitStart) and wait for the
 * host, the first drawer, to receive the dealt choices.
 */
async function startAndReachWordSelect(room: RoomPage, hostPage: Page): Promise<void> {
  const begun = await room.clickRoomActionAndConfirm(
    TESTIDS.startGameButton,
    '开始游戏？',
    'drawguess.game.begin',
  );
  const wordSelectTitle = hostPage.getByTestId(TESTIDS.drawGuessWordSelectTitle);
  await expect(wordSelectTitle, begun.uiMessage('the word selection shown')).toContainText(
    '请选择本轮题目',
  );
  // The server deals the choices after the begin commits (E2E seeds 20 words, so 3 arrive).
  await expect(wordSelectTitle).toHaveText(WORD_SELECT_TITLE, { timeout: DRAWGUESS_WORD_DEAL_MS });
}

/** Every page is back in the lobby after the host's restart receipt. */
async function expectEveryPageInLobby(fixture: MultiPlayerFixture): Promise<void> {
  for (const page of fixture.pages) {
    await new RoomPage(page).expectPhase('lobby', BROADCAST_SETTLE_MS);
    await expectLobbySummary(page);
  }
}

/** The group names the game and seat count; the bookmark is the only visible title. */
async function expectLobbySummary(page: Page): Promise<void> {
  await expect(page.getByTestId(TESTIDS.roomGameSummary)).toHaveAccessibleName('你画我猜（4人）');
  await expect(page.getByTestId(TESTIDS.roomGameSummaryTitle)).toHaveText('配置');
}

/**
 * Where a guesser's log stands during the drawing step: split, the whole log in the side column
 * beside the canvas; column (narrower than DrawGuess's 768px wide layout), the peek row under the
 * drawing that opens it (DrawGuessRoomScreen.tsx guessLog).
 */
async function expectGuessLogPlacement(page: Page, expected: 'split' | 'column') {
  expect(await new RoomPage(page).arrangement(page.getByTestId(TESTIDS.drawGuessTaskFrame))).toBe(
    expected,
  );
  const aside = page.getByTestId(TESTIDS.roomTaskFrameAside);
  const peek = page.getByTestId(TESTIDS.drawGuessGuessPeek);
  if (expected === 'split') {
    await expect(aside.getByTestId(TESTIDS.drawGuessGuessLog)).toBeVisible();
    await expect(peek).toHaveCount(0);
  } else {
    await expect(peek).toBeVisible();
    await expect(aside).toHaveCount(0);
  }
}

test('create, guess, cancel or confirm restart without losing seats', async ({ browser }) => {
  const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
  const hostPage = fixture.pages[0];
  const joinerPage = fixture.pages[1]!;
  const secondJoinerPage = fixture.pages[2]!;
  const thirdJoinerPage = fixture.pages[3]!;
  try {
    // One guesser holds a portrait phone (the one-column room arrangement) while the others keep
    // the desktop window, which splits the room (DESIGN.md Room arrangement): one room covers the
    // guess log in the side column and under the drawing.
    await joinerPage.setViewportSize({ width: 390, height: 844 });
    const room = await createDrawGuessRoom(hostPage);

    await test.step('guide opens from the room', async () => {
      await room.clickRoomAction(TESTIDS.roomGuideButton('drawguess'));
      await room.expectGuideFits('drawguess');
      await expect(hostPage.getByTestId(TESTIDS.gameGuideHeading)).toHaveText('一人作画，其余人猜');
      await hostPage.getByTestId(TESTIDS.roomDialogCloseButton).click();
      await expect(hostPage.getByTestId(TESTIDS.gameGuideScreenRoot('drawguess'))).toBeHidden();
    });

    const code = await room.getRoomCode();
    await room.seatAt(0);
    const joinerRoom = new RoomPage(joinerPage);
    await joinerRoom.joinViaCode(code);
    await joinerRoom.seatAt(1);

    await test.step('start is gated until the room is full', async () => {
      const startButton = room.actionZone.getByTestId(TESTIDS.startGameButton);
      await expect(startButton).toBeDisabled();
      await expect(startButton).toHaveAccessibleDescription('座位尚未坐满（还差 2 人）');
      // Pressing the blocked key starts nothing and answers with the reason in a notice.
      await startButton.focus();
      await hostPage.keyboard.press('Enter');
      await expectToast(hostPage, '暂不可操作');
      await expectToast(hostPage, '座位尚未坐满（还差 2 人）');
      await expect(startButton).toBeDisabled();
    });

    await test.step('real players join to reach a full room', async () => {
      for (const [seat, page] of [secondJoinerPage, thirdJoinerPage].entries()) {
        const joiner = new RoomPage(page);
        await joiner.joinViaCode(code);
        await joiner.seatAt(seat + 2);
      }
      await room.expectRoomAction(TESTIDS.startGameButton, '开始游戏', BROADCAST_SETTLE_MS);
    });

    await test.step('start the game and reach wordSelect', async () => {
      // Host (seat 0) is the first drawer. Words are dealt randomly; no word is asserted.
      await startAndReachWordSelect(room, hostPage);
      await expect(joinerPage.getByTestId(TESTIDS.drawGuessWordSelectTitle)).toHaveText(
        /正在选词…$/,
        { timeout: BROADCAST_SETTLE_MS },
      );
    });

    const chosenWord = await test.step('drawer selects a word and drawing begins', async () => {
      const wordChoice = hostPage.getByTestId(TESTIDS.drawGuessWordChoice(0));
      const word = await wordChoice.innerText();
      // `drawguess.word.choose` (DrawGuessRoomScreen.tsx DrawGuessWordSelectView chooseKey).
      const chosen = await awaitCommit(hostPage, 'drawguess.word.choose', wordChoice);
      await expect(
        hostPage.getByTestId(TESTIDS.drawGuessDrawingCanvas),
        chosen.uiMessage('the drawing canvas shown'),
      ).toBeVisible();
      await expect(hostPage.getByTestId(TESTIDS.drawGuessWordSelectTitle)).toHaveCount(0);
      await drawColorRows(hostPage, hostPage.getByTestId(TESTIDS.drawGuessDrawingCanvas), true);
      const guessInput = joinerPage.getByTestId(TESTIDS.drawGuessGuessInput);
      // The guesser sees the drawing step after the drawer's receipt.
      await expect(guessInput).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      // Every guesser shows the drawing step first, so the absence below reads the current step.
      for (const page of fixture.pages) {
        if (page !== hostPage) {
          await expect(page.getByTestId(TESTIDS.drawGuessGuessInput)).toBeVisible({
            timeout: BROADCAST_SETTLE_MS,
          });
        }
        await expect(page.getByTestId(TESTIDS.roomScreenRoot)).not.toContainText('放弃本轮');
      }
      await expectGuessLogPlacement(secondJoinerPage, 'split');
      await expectGuessLogPlacement(joinerPage, 'column');
      await joinerRoom.expectRoomActionAbsent(TESTIDS.restartButton);
      await joinerRoom.expectRoomActionAbsent(TESTIDS.startGameButton);
      await expect(guessInput).toHaveAccessibleName('猜词输入框');
      await guessInput.fill(word);
      await test.step('send a flower without losing the guess draft', async () => {
        const flower = joinerPage.getByTestId(TESTIDS.drawingReactionChoice('flower'));
        await expect(flower).toHaveAccessibleName('送鲜花');
        const sent = await awaitCommit(joinerPage, 'drawguess.reaction.send', flower);
        await expect(flower, sent.uiMessage('the accepted flower')).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await expect(joinerPage.getByTestId(TESTIDS.drawingReactionChoice('egg'))).toBeDisabled();
        await expect(
          joinerPage.getByTestId(TESTIDS.drawingReactionChoice('tomato')),
        ).toBeDisabled();
        await expect(hostPage.getByTestId(TESTIDS.drawingReactionAnnouncement)).toContainText(
          '送来一束鲜花',
          { timeout: BROADCAST_SETTLE_MS },
        );
        await expect(guessInput).toHaveValue(word);
      });
      // A stage has no action zone: the menu holds the configuration, and nothing of the host's.
      const menu = await joinerRoom.openMenu();
      await expect(menu.getByTestId(TESTIDS.restartButton)).toHaveCount(0);
      await menu.getByTestId(TESTIDS.roomConfigurationButton).click();
      // A row closes the menu before it acts.
      await joinerRoom.expectMenuClosed();
      await joinerPage.getByTestId(TESTIDS.roomDialogCloseButton).click();
      await expect(guessInput).toHaveValue(word);
      const sendGuess = joinerPage.getByTestId(TESTIDS.drawGuessGuessSendButton);
      await expect(sendGuess).toHaveAccessibleName('发送猜词');
      // `drawguess.guess.submit` (DrawGuessRoomScreen.tsx submitGuess).
      const guessed = await awaitCommit(joinerPage, 'drawguess.guess.submit', sendGuess);
      await expect(
        joinerPage.getByTestId(TESTIDS.drawGuessGuessLockedBar),
        guessed.uiMessage('the locked guess bar'),
      ).toHaveText('已猜中，等待本轮结束');
      return word;
    });

    await test.step('cancel keeps the current game and confirmation returns everyone to the lobby', async () => {
      await room.clickRoomAction(TESTIDS.restartButton);
      expect(await readPromptText(hostPage, '重新开始？')).toContain('不结算战绩与奖励');
      await pressPromptButton(hostPage, {
        title: '重新开始？',
        buttonIndex: 0,
        buttonLabel: '取消',
        command: null,
      });
      await expect(hostPage.getByTestId(TESTIDS.drawGuessDrawingCanvas)).toBeVisible();
      await expect(joinerPage.getByTestId(TESTIDS.drawGuessGuessLockedBar)).toHaveText(
        '已猜中，等待本轮结束',
      );

      for (const page of [secondJoinerPage, thirdJoinerPage]) {
        await page.getByTestId(TESTIDS.drawGuessGuessInput).fill(chosenWord);
        await awaitCommit(
          page,
          'drawguess.guess.submit',
          page.getByTestId(TESTIDS.drawGuessGuessSendButton),
        );
      }
      const png = joinerPage.getByTestId(TESTIDS.drawGuessRoundPicture);
      await expect(png).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
      await expectColorRows(png);

      // `drawguess.game.restart` (drawGuessRoomAdapter.ts).
      await room.expectPhase('lobby', await room.restart());
      await expectEveryPageInLobby(fixture);
      for (const page of fixture.pages) {
        await expect(page.getByTestId(TESTIDS.drawGuessDrawingCanvas)).toHaveCount(0);
        await expect(page.getByTestId(TESTIDS.drawGuessGuessLog)).toHaveCount(0);
        await expect(page.getByTestId(TESTIDS.mySeatBadge)).toBeVisible();
      }
      expect(await room.getRoomCode()).toBe(code);
      await room.expectSeatCount(PLAYER_COUNT);
      await room.expectRoomAction(TESTIDS.startGameButton, '开始游戏');
      await joinerPage.reload();
      await waitForRoomScreenReady(joinerPage, { entry: 'other' });
      await expectLobbySummary(joinerPage);
      await expect(joinerPage.getByTestId(TESTIDS.mySeatBadge)).toBeVisible();
    });

    await test.step('the preserved room starts again and can restart during word selection', async () => {
      await startAndReachWordSelect(room, hostPage);
      // `drawguess.game.restart` (drawGuessRoomAdapter.ts).
      await room.expectPhase('lobby', await room.restart());
      await expectEveryPageInLobby(fixture);
    });
  } finally {
    await closeAll(fixture);
  }
});

/**
 * The wordSelect deadline (`DRAWGUESS_WORD_SELECT_SECONDS`, from the dealt choices) is crossed:
 * the timeout auto-assign shares beginDrawing with a manual choice, so the advance shows as the
 * drawing canvas. Drawing (90 s) and roundEnd (8 s) are not crossed, and no guess is sent, so no
 * guess compression of the deadline can occur.
 */
definePhaseExpiryTests({
  gameType: 'drawguess',
  playerCount: PLAYER_COUNT,
  deadlineSeconds: DRAWGUESS_WORD_SELECT_SECONDS,
  collectsFinalInputs: false,
  reachDeadlineStep: async (fixture) => {
    const hostPage = fixture.pages[0];
    const room = await createDrawGuessRoom(hostPage);
    await seatEveryPlayer(fixture, room);
    await startAndReachWordSelect(room, hostPage);
  },
  expectAdvanced: async (fixture, budgetMs) => {
    await expect(fixture.pages[0].getByTestId(TESTIDS.drawGuessDrawingCanvas)).toBeVisible({
      timeout: budgetMs,
    });
    await drawColorRows(
      fixture.pages[0],
      fixture.pages[0].getByTestId(TESTIDS.drawGuessDrawingCanvas),
      false,
    );
  },
});
