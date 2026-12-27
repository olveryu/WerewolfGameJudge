import { type Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { expectPage, focusFromKeyboard, parkPointer, test } from './capture';
import {
  decryptoDecodeFixture,
  decryptoEncryptFixture,
  decryptoEndedFixture,
  decryptoInterceptFixture,
  decryptoRoundResultFixture,
  decryptoRoundResultPlayerFixture,
  decryptoSharedEndedFixture,
  decryptoSpectatorFixture,
  decryptoTakeoverFixture,
  decryptoTiebreakFixture,
  decryptoWaitingFixture,
  type RoomFixture,
} from './room-fixtures';
import { enterFixtureRoom } from './roomScene';
import { setRootTextScale } from './shelves';

/** The rules at a foldable's unfolded width (about 700px), the widest the app is laid out for. */
/** The phone height the Decrypto stage is designed in (the samples' 390×664). */
const DECRYPTO_STAGE_VIEWPORT = { width: 390, height: 664 } as const;

/** A Decrypto fixture room at 390×664, the stage at rest under a parked pointer. */
async function enterDecryptoStage(page: Page, fixture: RoomFixture): Promise<void> {
  await page.setViewportSize(DECRYPTO_STAGE_VIEWPORT);
  await enterFixtureRoom(page, 'decrypto', fixture);
  await expect(page.getByTestId(TESTIDS.decryptoStage)).toBeVisible();
  await parkPointer(page);
}

/**
 * The past-clue board is the stage's one scroller: the stage body does not overflow and the
 * board is its direct child; with `scrolls`, the board itself overflows (its lists scroll inside
 * it). Reads the body as the board's parent element by its `decrypto-stage-body` class, a
 * measurement exception to the test-ID rule (e2e/AGENTS.md).
 */
async function expectBoardIsTheScroller(
  page: Page,
  team: 'blue' | 'purple',
  { scrolls }: { readonly scrolls: boolean },
): Promise<void> {
  const layout = await page.getByTestId(TESTIDS.decryptoNoteBoard(team)).evaluate((board) => {
    const body = board.parentElement;
    if (body === null) throw new Error('[FAIL-FAST] Decrypto board has no parent');
    return {
      isBodyChild: body.classList.contains('decrypto-stage-body'),
      bodyOverflow: body.scrollHeight - body.clientHeight,
      boardOverflow: board.scrollHeight - board.clientHeight,
    };
  });
  expect(layout.isBodyChild, 'the board is a direct child of the stage body').toBe(true);
  expect(layout.bodyOverflow, 'the stage body does not overflow').toBeLessThanOrEqual(0);
  if (scrolls) expect(layout.boardOverflow, 'the board scrolls inside itself').toBeGreaterThan(0);
}

/**
 * Each number key fills its head slot (Pressable `fill`); scrolled to its end, the board keeps
 * its first head pinned at its top. Reads each key's slot as its `.decrypto-note-head-slot`
 * ancestor, a measurement exception to the test-ID rule (e2e/AGENTS.md). Leaves the board at its
 * start.
 */
async function expectBoardKeysFillAndPin(page: Page): Promise<void> {
  for (const number of [1, 2, 3, 4]) {
    const heights = await page.getByTestId(TESTIDS.decryptoNumberOption(number)).evaluate((key) => {
      const slot = key.closest('.decrypto-note-head-slot');
      if (slot === null) throw new Error('[FAIL-FAST] Decrypto number key outside its slot');
      return {
        key: key.getBoundingClientRect().height,
        slot: slot.getBoundingClientRect().height,
      };
    });
    expect(heights.key, `number key ${number} fills its slot`).toBe(heights.slot);
  }
  const board = page.getByTestId(TESTIDS.decryptoNoteBoard('blue'));
  const offset = await board.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
    const head = element.querySelector('.decrypto-note-head-slot');
    if (head === null) throw new Error('[FAIL-FAST] Decrypto board has no head');
    const result = head.getBoundingClientRect().top - element.getBoundingClientRect().top;
    element.scrollTop = 0;
    return result;
  });
  expect(offset, 'the first head stays pinned at the board top').toBe(0);
}

/**
 * Asserts a pressed number key paints its team's pressed fill (the key's own `--team-press-fill`,
 * resolved through a probe element and removed after reading, so both sides are the browser's
 * resolved colour) and a used key is dashed without a shadow: the state rules win over the key's
 * base rule.
 */
async function expectBoardKeyStates(
  page: Page,
  { pressed, used }: { readonly pressed: number; readonly used: number },
): Promise<void> {
  const face = (number: number) =>
    page.getByTestId(TESTIDS.decryptoNumberOption(number)).evaluate((key) => {
      const element = key.querySelector('.decrypto-key');
      if (element === null) throw new Error('[FAIL-FAST] Decrypto number key has no face');
      const style = getComputedStyle(element);
      const teamPressFill = style.getPropertyValue('--team-press-fill').trim();
      if (teamPressFill === '')
        throw new Error('[FAIL-FAST] Decrypto number key has no team press fill');
      const probe = document.createElement('div');
      probe.style.background = teamPressFill;
      document.body.append(probe);
      const pressedFill = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        background: style.backgroundColor,
        borderTopStyle: style.borderTopStyle,
        boxShadow: style.boxShadow,
        pressedFill,
      };
    });
  const usedFace = await face(used);
  expect(usedFace.borderTopStyle).toBe('dashed');
  expect(usedFace.boxShadow).toBe('none');
  const restingFace = await face(pressed);
  expect(restingFace.background).not.toBe(restingFace.pressedFill);
  await page.getByTestId(TESTIDS.decryptoNumberOption(pressed)).hover();
  await page.mouse.down();
  const pressedFace = await face(pressed);
  expect(pressedFace.background).toBe(pressedFace.pressedFill);
}

/** A Decrypto decode screen with `used` number keys already pressed into the guess draft. */
async function enterDecryptoDecode(
  page: Page,
  fixture: ReturnType<typeof decryptoDecodeFixture>,
): Promise<void> {
  await enterDecryptoStage(page, fixture);
  for (const number of fixture.used) {
    const key = page.getByTestId(TESTIDS.decryptoNumberOption(number));
    await key.click();
    await expect(key).toHaveAttribute('aria-disabled', 'true');
  }
  await parkPointer(page);
}

/**
 * The Decrypto stage at the samples' 390×664 (docs/decoding-battle-game-design.md): the past-clue
 * board in every step, from the tables the samples were drawn from (`decryptoPastClueData.ts`).
 * A board with lists is a scroll-driven fade (`blockScroller`), so those captures allow
 * scroll-driven animations.
 */
test.describe('Visual — decrypto stage', { tag: '@owner:decrypto' }, () => {
  test('round 8 fields and history stay above the pinned action on resize', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoEncryptFixture({ data: 'typical' }));
    for (const [width, height, percent] of [
      [320, 568, 100],
      [390, 844, 200],
      [806, 540, 100],
      [844, 390, 100],
      [390, 664, 100],
    ] as const) {
      await page.setViewportSize({ width, height });
      await setRootTextScale(page, percent);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expectBoardIsTheScroller(page, 'blue', { scrolls: false });
      const footer = page.getByTestId(TESTIDS.roomTaskFrameFooter);
      const top = await footer.evaluate((element) => element.getBoundingClientRect().top);
      await expect(page.getByTestId(TESTIDS.decryptoSubmitClues)).toBeInViewport({ ratio: 1 });
      for (const id of [
        ...[0, 1, 2].map((index) => TESTIDS.decryptoClueInput(index)),
        TESTIDS.decryptoNoteBoard('blue'),
      ]) {
        const item = page.getByTestId(id);
        await expect(item).toBeVisible();
        const bottom = await item.evaluate((element) => element.getBoundingClientRect().bottom);
        expect(bottom, `${width}×${height} at ${percent}%: ${id}`).toBeLessThanOrEqual(top);
      }
    }
  });

  test('decrypto encrypt, round 8', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
    await expectPage(app.page, 'decrypto-encrypt-round-8', { avatars: true, scrollDriven: true });
  });

  // A keyword wraps to two lines: every head still ends on one team rule (plan §4.6, equal heads).
  test('decrypto encrypt, long keywords', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoEncryptFixture({ data: 'extreme' }));
    // Each keyword sits in its column's head; the head's bottom edge carries the team rule.
    const bottoms = await Promise.all(
      [0, 1, 2, 3].map((index) =>
        page.getByTestId(TESTIDS.decryptoKeyword(index)).evaluate((word) => {
          const head = word.parentElement;
          if (head === null) throw new Error('[FAIL-FAST] Keyword outside a column head');
          return Math.round(head.getBoundingClientRect().bottom);
        }),
      ),
    );
    expect(new Set(bottoms).size).toBe(1);
    await expectPage(page, 'decrypto-encrypt-long', { avatars: true, scrollDriven: true });
  });

  test('decrypto encrypt, round 1', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'round1' }));
    await expectPage(app.page, 'decrypto-encrypt-round-1', { avatars: true });
  });

  for (const step of ['encrypt', 'guess'] as const) {
    test(`decrypto spectator, ${step}`, async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoSpectatorFixture({ step }));
      await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
      await expectPage(app.page, `decrypto-spectator-${step}`, {
        avatars: true,
        scrollDriven: true,
      });
    });
  }

  test('decrypto spectator, purple', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoSpectatorFixture({ step: 'guess' }));
    await page.getByTestId(TESTIDS.decryptoNoteFace('purple')).click();
    await expect(page.getByTestId(TESTIDS.decryptoNoteBoard('purple'))).toBeVisible();
    await parkPointer(page);
    await expectPage(page, 'decrypto-spectator-purple', { avatars: true, scrollDriven: true });
  });

  test('decrypto decode, round 1', async ({ app }) => {
    await enterDecryptoDecode(app.page, decryptoDecodeFixture({ data: 'round1' }));
    await expectPage(app.page, 'decrypto-decode-round-1', { avatars: true });
  });

  test('decrypto decode, round 2, a key used', async ({ app }) => {
    const { page } = app;
    const fixture = decryptoDecodeFixture({ data: 'round2', used: [4] });
    await enterDecryptoDecode(page, fixture);
    await expectBoardIsTheScroller(page, 'blue', { scrolls: false });
    await expectPage(page, 'decrypto-decode-round-2', { avatars: true, scrollDriven: true });
    await expectBoardKeyStates(page, { pressed: 2, used: 4 });
    await page.mouse.up();
  });

  test('decrypto intercept, round 2', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoInterceptFixture({ data: 'round2' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: false });
    await expectPage(app.page, 'decrypto-intercept-round-2', { avatars: true, scrollDriven: true });
  });

  for (const viewerTeam of ['blue', 'purple'] as const) {
    test(`decrypto decode, round 2, ${viewerTeam} key focused`, async ({ app }) => {
      const { page } = app;
      await enterDecryptoStage(page, decryptoDecodeFixture({ data: 'round2', viewerTeam }));
      await focusFromKeyboard(page, page.getByTestId(TESTIDS.decryptoNumberOption(1)));
      await expectPage(page, `decrypto-decode-round-2-${viewerTeam}-key-focused`, {
        avatars: true,
        scrollDriven: true,
      });
    });
  }

  test('decrypto encrypt, round 8, board focused', async ({ app }) => {
    const { page } = app;
    await enterDecryptoStage(page, decryptoEncryptFixture({ data: 'typical' }));
    await focusFromKeyboard(page, page.getByTestId(TESTIDS.decryptoNoteBoard('blue')));
    await expectPage(page, 'decrypto-encrypt-round-8-board-focused', {
      avatars: true,
      scrollDriven: true,
    });
  });

  test('decrypto decode, round 8', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(page, 'blue', { scrolls: true });
    await expectBoardKeysFillAndPin(page);
    await expectPage(page, 'decrypto-decode-round-8', { avatars: true, scrollDriven: true });
  });

  test('decrypto decode, round 8, board scrolled to its end', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await page.getByTestId(TESTIDS.decryptoNoteBoard('blue')).evaluate((board) => {
      board.scrollTop = board.scrollHeight;
    });
    await expectPage(page, 'decrypto-decode-round-8-scrolled', {
      avatars: true,
      scrollDriven: true,
    });
  });

  for (const data of ['long', 'extreme'] as const) {
    test(`decrypto decode, ${data} clues`, async ({ app }) => {
      await enterDecryptoDecode(app.page, decryptoDecodeFixture({ data }));
      await expectBoardIsTheScroller(app.page, 'blue', { scrolls: true });
      await expectPage(app.page, `decrypto-decode-${data}`, { avatars: true, scrollDriven: true });
    });
  }

  test('decrypto intercept, round 8', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoInterceptFixture({ data: 'typical' }));
    await expectBoardIsTheScroller(app.page, 'purple', { scrolls: true });
    await expectPage(app.page, 'decrypto-intercept-round-8', { avatars: true, scrollDriven: true });
  });

  // 「两队每轮」 opens on the stage board's own face (rounds only), then the other team's face
  // adds that team's board.
  test('decrypto rounds drawer, both faces', async ({ app }) => {
    const { page } = app;
    await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
    await page.getByTestId(TESTIDS.decryptoNoteDrawerKey).click();
    const own = page.getByTestId(TESTIDS.decryptoNoteDrawerFace('blue'));
    await expect(own).toHaveAttribute('aria-selected', 'true');
    await parkPointer(page);
    await expectPage(page, 'decrypto-rounds-drawer-own', { avatars: true, scrollDriven: true });
    await page.getByTestId(TESTIDS.decryptoNoteDrawerFace('purple')).click();
    await expect(page.getByTestId(TESTIDS.decryptoNoteDrawerFace('purple'))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await parkPointer(page);
    await expectPage(page, 'decrypto-rounds-drawer-other', { avatars: true, scrollDriven: true });
  });

  test('decrypto reveal in progress', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture({ stopAt: 'reveal' }));
    await expectPage(app.page, 'decrypto-reveal', { avatars: true });
  });

  test('decrypto round result, host', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoContinue)).toBeVisible();
    await expectPage(app.page, 'decrypto-round-result-host', { avatars: true });
  });

  test('decrypto round result, player', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultPlayerFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoContinue)).toHaveCount(0);
    await expectPage(app.page, 'decrypto-round-result-player', { avatars: true });
  });

  // Round 2's result has interception rows; only the decode row marks its wrong cell (N6).
  test('decrypto round 2 result', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoRoundResultFixture({ data: 'roundTwoResult' }));
    await expectPage(app.page, 'decrypto-round-result-round-2', { avatars: true });
  });

  test('decrypto encryptor waiting', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoWaitingFixture());
    await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
    await expectPage(app.page, 'decrypto-waiting', { avatars: true, scrollDriven: true });
  });

  for (const data of ['tiebreakRound8', 'tiebreakRound2'] as const) {
    test(`decrypto tiebreak, ${data}`, async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data }));
      await expectBoardIsTheScroller(app.page, 'purple', { scrolls: data === 'tiebreakRound8' });
      await expectPage(
        app.page,
        `decrypto-tiebreak-${data === 'tiebreakRound8' ? 'round-8' : 'round-2'}`,
        {
          avatars: true,
          scrollDriven: true,
        },
      );
    });
  }

  test('decrypto ended', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoOutcome)).toBeVisible();
    await expectPage(app.page, 'decrypto-ended', { avatars: true });
  });

  test('decrypto ended, shared', async ({ app }) => {
    await enterDecryptoStage(app.page, decryptoSharedEndedFixture());
    await expect(app.page.getByTestId(TESTIDS.decryptoOutcome)).toBeVisible();
    await expectPage(app.page, 'decrypto-ended-shared', { avatars: true });
  });

  // The takeover screens read the bot's private view over HTTP: held, the stage shows it
  // loading; answered with a server error, it offers 重试.
  for (const answer of ['loading', 'failed'] as const) {
    test(`decrypto takeover, ${answer}`, async ({ app }) => {
      const { page } = app;
      const fixture = decryptoTakeoverFixture();
      await page.route('**/api/games/decrypto/rooms/*/takeover-view*', async (route) => {
        if (answer === 'failed') await route.fulfill({ status: 500, body: '' });
        // Held: never answered, so the read stays in flight for the capture.
      });
      await enterDecryptoStage(page, fixture);
      await takeOverDecryptoBot(page, fixture.botSeat);
      if (answer === 'failed') {
        await expect(page.getByTestId(TESTIDS.decryptoStage)).toHaveText(
          '无法读取接管席位的最新信息重试',
        );
      } else {
        await expect(page.getByTestId(TESTIDS.decryptoStage)).toContainText(
          '正在读取接管席位的游戏信息',
        );
      }
      await parkPointer(page);
      await expectPage(page, `decrypto-takeover-${answer}`, { avatars: true });
    });
  }
});

/** Takes over `seat`'s bot from the stage HUD's roster sheet. */
async function takeOverDecryptoBot(page: Page, seat: number): Promise<void> {
  await page.getByTestId(TESTIDS.roomStageRosterChip).click();
  await expect(page.getByTestId(TESTIDS.roomStageRosterSheet)).toBeVisible();
  await page.getByTestId(TESTIDS.roomStageTakeOverButton(seat)).click();
  await expect(page.getByTestId(TESTIDS.controlledSeatBanner)).toBeVisible();
}

/**
 * The Decrypto stage under WebKit (the iPhone WeChat web view's engine), which draws the board's
 * sticky heads, its scroll-driven fade and the keys' fill itself.
 */
test.describe(
  'Visual — decrypto stage, WebKit iPhone',
  { tag: ['@webkit-iphone', '@owner:decrypto'] },
  () => {
    test('decrypto encrypt, round 8, WebKit', async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoEncryptFixture({ data: 'typical' }));
      await expectBoardIsTheScroller(app.page, 'blue', { scrolls: false });
      await expectPage(app.page, 'decrypto-webkit-iphone-encrypt-round-8', {
        avatars: true,
        scrollDriven: true,
      });
    });

    test('decrypto decode, round 8, WebKit', async ({ app }) => {
      const { page } = app;
      await enterDecryptoDecode(page, decryptoDecodeFixture({ data: 'typical' }));
      await expectBoardIsTheScroller(page, 'blue', { scrolls: true });
      await expectBoardKeysFillAndPin(page);
      await expectPage(page, 'decrypto-webkit-iphone-decode-round-8', {
        avatars: true,
        scrollDriven: true,
      });
    });

    test('decrypto tiebreak, round 8, WebKit', async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data: 'tiebreakRound8' }));
      await expectBoardIsTheScroller(app.page, 'purple', { scrolls: true });
      await expectPage(app.page, 'decrypto-webkit-iphone-tiebreak-round-8', {
        avatars: true,
        scrollDriven: true,
      });
    });

    test('decrypto tiebreak, round 2, WebKit', async ({ app }) => {
      await enterDecryptoStage(app.page, decryptoTiebreakFixture({ data: 'tiebreakRound2' }));
      await expectBoardIsTheScroller(app.page, 'purple', { scrolls: false });
      await expectPage(app.page, 'decrypto-webkit-iphone-tiebreak-round-2', {
        avatars: true,
        scrollDriven: true,
      });
    });
  },
);
