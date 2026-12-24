import { type Page } from '@playwright/test';

import { TemplateCategory } from '../../packages/game-engine/src/games/werewolf/public';
import { UNDERCOVER_TEST_WORD_PAIR } from '../../packages/web/src/test-utils/undercoverState';
import { TESTIDS } from '../../packages/web/src/testids';
import { IDENTITY_REVEAL_TIMELINE } from '../../packages/web/src/theme/motion';
import { expect } from '../fixtures/app.fixture';
import { FULL_MOTION_REVEAL_UNLOCK_TIMEOUT_MS } from '../helpers/budgets';
import { selectGameMode, startRoomCreation } from '../helpers/home';
import { gotoWithRetry } from '../helpers/ui';
import { BoardPickerPage } from '../pages/BoardPickerPage';
import { ConfigPage } from '../pages/ConfigPage';
import { FibRoomPage } from '../pages/FibRoomPage';
import { RoomPage } from '../pages/RoomPage';
import { expectPage, expectPagePressed, openEveryFold, parkPointer, test } from './capture';
import { expectSelectFitsEveryOption } from './pageFlows';
import {
  avalonNominationFixture,
  avalonViewingFixture,
  fibkingEndedFixture,
  fibkingSpectatorEndedFixture,
  fibkingViewingFixture,
  secrethitlerViewingFixture,
  undercoverViewingFixture,
  werewolfAvengerViewingFixture,
  werewolfTwelveSeatNightFixture,
} from './room-fixtures';
import {
  enterWerewolfFixtureRoom,
  enterWerewolfNightFixtureRoom,
  openIdentityReveal,
  startIdentityReveal,
} from './roomFlows';
import { enterFixtureRoom } from './roomScene';
import { setRootTextScale } from './shelves';

test.describe('Visual — rules, foldable width', () => {
  test.use({ viewport: { width: 700, height: 900 } });

  test('werewolf rules page at 700px', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await expect(app.page.getByTestId(TESTIDS.encyclopediaScreenRoot)).toBeVisible();
    await expectPage(app.page, 'werewolf-encyclopedia-700');
  });

  test('avalon room rules at 700px', async ({ app }) => {
    const { page } = app;
    await openAvalonRoomRules(page);
    await selectAvalonQuickstart(page);
    await expectPage(page, 'avalon-room-rules-700', { avatars: true });
  });
});

async function openAvalonRoomRules(page: Page): Promise<void> {
  const room = await enterFixtureRoom(page, 'avalon', avalonNominationFixture());
  await room.clickRoomAction(TESTIDS.roomGuideButton('avalon'));
  await expect(page.getByTestId(TESTIDS.gameRulesTab('room'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await expect(page.getByTestId(TESTIDS.gameGuideScreenRoot('avalon'))).toContainText(
    '本局任务与组队',
  );
}

async function selectAvalonQuickstart(page: Page): Promise<void> {
  const play = page.getByTestId(TESTIDS.gameRulesTab('play'));
  await play.click();
  await expect(play).toHaveAttribute('aria-selected', 'true');
}

/** The twelve-seat werewolf room's rules sheet, open on its own tab (本局). */
async function openWerewolfRoomRules(page: Page): Promise<void> {
  await enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture());
  await new RoomPage(page).clickRoomAction(TESTIDS.roomEncyclopediaButton);
  await expect(page.getByTestId(TESTIDS.gameRulesTab('room'))).toHaveAttribute(
    'aria-selected',
    'true',
  );
}

/**
 * The open werewolf rules sheet's 快速上手 tab with its loop scrolled into the sheet's body, shot
 * at the viewport the page was opened with (a describe's `viewport`, never a resize).
 */
async function expectWerewolfRulesQuickstart(page: Page, name: string): Promise<void> {
  const playTab = page.getByTestId(TESTIDS.gameRulesTab('play'));
  await playTab.click();
  await expect(playTab).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId(TESTIDS.gameRulesFlow).scrollIntoViewIfNeeded();
  await expectPage(page, name, { avatars: true });
}

/**
 * The rules loop in the room's sheet at a 360px viewport: check the stage phrases and the return
 * target as the available content width determines the layout. The page opens at that width:
 * a resized open sheet moves to its new resting point through a transform transition
 * (AppDialog.css), and a scroll into view measured during it lands at a different offset.
 */
test.describe('Visual — rules, narrowest cell', () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test('werewolf room rules, 快速上手 at 360px', async ({ app }) => {
    const { page } = app;
    await openWerewolfRoomRules(page);
    await expectWerewolfRulesQuickstart(page, 'werewolf-room-rules-quickstart-360');
  });
});

/**
 * Rules at 390px (shared GameRules): a room's rules dialog (werewolf opens on 本局, then the
 * four-stage loop of 快速上手; avalon), a long rules page in both tabs, the
 * toolbox's one page. A room's rules open as a partly open sheet (docs/DESIGN.md「浮层」): avalon's
 * is also shot as it opens, its first screen; the other shots scroll the loop into the sheet's body.
 */
test.describe('Visual — rules', () => {
  test('werewolf room rules, 本局 and 快速上手', async ({ app }) => {
    const { page } = app;
    await openWerewolfRoomRules(page);
    await expectPage(page, 'werewolf-room-rules-room', { avatars: true });
    await expectWerewolfRulesQuickstart(page, 'werewolf-room-rules-quickstart');
  });

  test('avalon room rules', async ({ app }) => {
    const { page } = app;
    await openAvalonRoomRules(page);
    await expectPage(page, 'avalon-room-rules-first-screen', { avatars: true });
    await selectAvalonQuickstart(page);
    await page.getByTestId(TESTIDS.gameRulesFlow).scrollIntoViewIfNeeded();
    await expectPage(page, 'avalon-room-rules', { avatars: true });
  });

  test('secret hitler rules page, both tabs', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/secrethitler/guide');
    await expect(page.getByTestId(TESTIDS.gameGuideHeading)).toBeVisible();
    await expectPage(page, 'secrethitler-rules-quickstart');
    await page.getByTestId(TESTIDS.gameRulesTab('full')).click();
    await expect(page.getByTestId(TESTIDS.gameRulesTab('full'))).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expectPage(page, 'secrethitler-rules-full');
  });

  test('toolbox rules page, no tabs', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/toolbox/guide');
    await expect(page.getByTestId(TESTIDS.gameGuideHeading)).toBeVisible();
    await expect(page.getByTestId(TESTIDS.gameRulesTab('full'))).toHaveCount(0);
    await expectPage(page, 'toolbox-rules');
  });
});

/**
 * A board's strategy, folded and opened. The panel scrolls inside itself, so the window is tall
 * enough to show the opened guide whole; the width stays 390px.
 */
test.describe('Visual — board strategy', () => {
  test.use({ viewport: { width: 390, height: 2400 } });

  test('werewolf board strategy, folded and opened', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    const strategy = await boardPicker.openStrategy('预女猎白');
    await expectPage(page, 'werewolf-board-strategy-folded');
    await openEveryFold(strategy);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-board-strategy-opened');
  });

  // The ruled folds held in all four tones: 好人 (good), 狼人 (evil), 第三方 (third), 更多 (neutral).
  test('werewolf board strategy with a third party, folds pressed', async ({ app }) => {
    const { page } = app;
    await startRoomCreation(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.openStrategy('吹笛者', TemplateCategory.ThirdParty);
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'werewolf-board-strategy-third-party-pressed',
      `[data-testid="${TESTIDS.boardStrategyPanel}"] [data-testid="${TESTIDS.disclosureSummary}"]`,
    );
  });
});

/**
 * Role introductions: the identity card's `intro` entrance (the dwell frame without line art or
 * ink, the keys 关闭 / AI 攻略 / board key), from the config page, the encyclopedia and a game
 * room's public view (a glyph card).
 */
test.describe('Visual — role introductions', () => {
  test('role information reflows around the card and keeps the close key reachable', async ({
    app,
  }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/werewolf/guide?roleId=seer');
    const plate = page.getByTestId(TESTIDS.roleCardName);
    await expect(plate).toHaveText('预言家');
    await setRootTextScale(page, 200);
    const close = page.getByTestId(TESTIDS.roleIntroCloseButton);
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(viewport);
      const bounds = await plate.evaluate(async (title) => {
        await document.fonts.ready;
        const scene = title.closest('.identity-reveal-scene');
        const info = scene?.querySelector('.identity-reveal-info');
        const card = title.closest('.identity-reveal-card');
        const skills = scene?.querySelector('.identity-skill-box');
        if (!info || !card || !skills) throw new Error('[FAIL-FAST] incomplete reveal');
        const facts = info.getBoundingClientRect();
        const portrait = card.getBoundingClientRect();
        const description = skills.getBoundingClientRect();
        const name = title.getBoundingClientRect();
        return {
          separate:
            portrait.bottom <= facts.top &&
            (facts.bottom <= description.top || facts.right <= description.left),
          plateFits:
            title.scrollWidth <= title.clientWidth &&
            name.left >= portrait.left &&
            name.right <= portrait.right,
          infoFits: info.scrollWidth <= info.clientWidth && facts.width >= portrait.width,
        };
      });
      expect(bounds).toEqual({ separate: true, plateFits: true, infoFits: true });
      await close.scrollIntoViewIfNeeded();
      await expect(close).toBeInViewport({ ratio: 1 });
    }
    await close.click();
    await expect(plate).toBeHidden();
  });

  test('werewolf config, witch with its variant switch', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await selectGameMode(page, 'werewolf');
    const boardPicker = new BoardPickerPage(page);
    await boardPicker.waitForReady();
    await boardPicker.selectDefaultTemplate();
    const config = new ConfigPage(page);
    await config.waitForReady();
    await config.openRoleCard('witch');
    // An introduction opens on 关闭, the one key that leaves without a decision.
    await expect(page.getByTestId(TESTIDS.roleIntroCloseButton)).toBeFocused();
    await parkPointer(page);
    await expectPage(page, 'intro-werewolf-config-witch', { scrollDriven: true });
  });

  test('werewolf encyclopedia, seer', async ({ app }) => {
    const { page } = app;
    // The roleId deep link opens the roles segment with the seer's introduction.
    await gotoWithRetry(page, '/game/werewolf/guide?roleId=seer');
    await expect(page.getByTestId(TESTIDS.roleCardName)).toHaveText('预言家');
    await parkPointer(page);
    await expectPage(page, 'intro-werewolf-encyclopedia-seer', { scrollDriven: true });
  });

  test('fibking public result, a seated player with their own portrait', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'fibking', fibkingEndedFixture());
    await new FibRoomPage(page).viewResult();
    await parkPointer(page);
    await expectPage(page, 'intro-fibking-public-result', { scrollDriven: true });
  });

  test('fibking public result, a spectator on the glyph card', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'fibking', fibkingSpectatorEndedFixture());
    // A spectator's result carries no identity of their own, so it opens without asking.
    await new FibRoomPage(page).clickRoomAction(TESTIDS.fibViewResultButton);
    const modal = page.getByTestId(TESTIDS.fibIdentityModal);
    await expect(modal.getByTestId(TESTIDS.fibIdentityRole)).toHaveText('公开结果');
    await parkPointer(page);
    await expectPage(page, 'intro-fibking-spectator-result', { scrollDriven: true });
  });
});

/** Undercover pairs from 4 to 16 characters (the word editor's limit), shot from the civilian's side. */
const UNDERCOVER_LONG_WORD_PAIRS = [
  [4, { id: 'pair-4', wordA: '冰糖葫芦', wordB: '拔丝地瓜' }],
  [7, { id: 'pair-7', wordA: '西红柿鸡蛋盖饭', wordB: '青椒土豆丝盖饭' }],
  [
    10,
    {
      id: 'pair-10',
      wordA: '老北京炸酱面配黄瓜丝',
      wordB: '上海葱油拌面加荷包蛋',
    },
  ],
  [
    16,
    {
      id: 'pair-16',
      wordA: '超大号珍珠奶茶加椰果去冰少糖套餐',
      wordB: '超大号芋泥奶茶加布丁去冰半糖套餐',
    },
  ],
] as const;

test.describe('Visual — identity reveal dwell frames', () => {
  test('werewolf avenger, first view', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-werewolf-avenger-first', { scrollDriven: true });
  });

  // `visual-390` runs with reduced motion; this frame is where the full-motion sequence comes to
  // rest.
  test('werewolf avenger, first view at full motion', async ({ app }) => {
    await app.page.emulateMedia({ reducedMotion: 'no-preference' });
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal, {
      unlockTimeout: FULL_MOTION_REVEAL_UNLOCK_TIMEOUT_MS,
    });
    await expectPage(app.page, 'reveal-werewolf-avenger-first-full', { scrollDriven: true });
  });

  test('werewolf avenger, review', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('review'));
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-werewolf-avenger-review', { scrollDriven: true });
  });

  test('avalon, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'avalon', avalonViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-avalon-first', { scrollDriven: true });
  });

  test('secret hitler, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', secrethitlerViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
    await expectPage(app.page, 'reveal-secrethitler-first', { scrollDriven: true });
  });

  test('fibking, first view', async ({ app }) => {
    await enterFixtureRoom(app.page, 'fibking', fibkingViewingFixture());
    await openIdentityReveal(app.page, '查看身份？', TESTIDS.fibIdentityModal);
    await expectPage(app.page, 'reveal-fibking-first', { scrollDriven: true });
  });

  for (const role of ['civilian', 'undercover', 'blank'] as const) {
    test(`undercover ${role}, first view`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture(role, UNDERCOVER_TEST_WORD_PAIR),
      );
      await openIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await expectPage(app.page, `reveal-undercover-${role}-first`, { scrollDriven: true });
    });
  }

  // The plate only says 「你的词」; the word wraps in the left column at any length.
  for (const [length, wordPair] of UNDERCOVER_LONG_WORD_PAIRS) {
    test(`undercover civilian, ${length}-character word`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture('civilian', wordPair),
      );
      await openIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await expectPage(app.page, `reveal-undercover-word-${length}`, { scrollDriven: true });
    });
  }
});

/**
 * Moments of the reveal's ink stage, in ms from the entrance start (theme/motion.ts):
 * - `bloom`: early in the bloom, the line art inside a small frayed disc (its edge on screen);
 * - `hold`: the disc at full size, the whole drawing under its name (the frame iOS WebKit once
 *   left without any line art, PR #556);
 * - `flood`: the ink half closed in, the drawing inside the frayed hole.
 * Only the ink stage is shot this way: from the flip on, Linux Playwright WebKit shows the card's
 * back where Chromium shows its face, frozen or not, and also in a review (no animation) and in a
 * bare textbook flip card (preserve-3d with backface-visibility: hidden and its -webkit- form;
 * CI runs 47552335111, 47552937558, 47553614927). That is Linux WebKit's 3D rendering under this
 * project's settings (only run with the iPhone 13 description), not the freezing and not the
 * component, so a frame with the card in it would not be a trustworthy baseline here; whether iOS
 * WebKit shows the face is checked on a real iPhone.
 */
const T = IDENTITY_REVEAL_TIMELINE;

const REVEAL_INK_MOMENTS = [
  ['bloom', T.bloomStart + T.bloom * 0.3],
  ['hold', (T.bloomStart + T.bloom + T.floodStart) / 2],
  ['flood', T.floodStart + T.flood / 2],
] as const;

/**
 * Stops the full-motion entrance at `ms` from its start. The entrance starts when the art has
 * decoded (`data-ready`); every animation of it is a CSS animation on the document timeline started
 * then. Once `data-ready` is seen, every document-timeline animation on the page is paused and
 * seeked to `ms`: the entrance's land on that moment, and the rest (the dialog's own ≤ 200 ms
 * entrance, earlier transitions) on their finished state, so the frame is one moment. Scroll-driven
 * animations (the skill box) run on their own timeline and are left alone: seeking one throws.
 */
async function freezeRevealEntrance(page: Page, dialogTestId: string, ms: number): Promise<void> {
  // `data-ready` marks the start of the entrance; no test ID carries it, so it is read inside the
  // dialog (a measurement exception like the avatar probe's class).
  const dialog = page.getByTestId(dialogTestId);
  await expect
    .poll(() => dialog.evaluate((root) => root.querySelector('[data-ready="true"]') !== null))
    .toBe(true);
  const frozen = await page.evaluate((at) => {
    const running = document
      .getAnimations()
      .filter((animation) => animation.timeline === document.timeline);
    for (const animation of running) {
      animation.pause();
      animation.currentTime = at;
    }
    return running.length;
  }, ms);
  expect(frozen, 'reveal entrance animations to freeze').toBeGreaterThan(0);
}

/**
 * The fitted drop-downs under WebKit (the iPhone WeChat web view's engine): each keeps one width
 * and draws every label whole. Its width once came from a character-count estimate in `ic` and
 * `ch` that iOS WebKit resolved narrower than the glyphs drawn, so every value showed an ellipsis.
 */
test.describe('Visual — fitted drop-downs, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('appearance rarity', async ({ app }) => {
    await gotoWithRetry(app.page, '/appearance');
    await expect(app.page.getByTestId(TESTIDS.appearanceScreen)).toBeVisible();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.raritySelect));
  });

  test('werewolf encyclopedia factions and board categories', async ({ app }) => {
    await gotoWithRetry(app.page, '/game/werewolf/guide');
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('roles')).click();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.encyclopediaFactionSelect));
    await app.page.getByTestId(TESTIDS.encyclopediaSegment('boards')).click();
    await expectSelectFitsEveryOption(app.page.getByTestId(TESTIDS.boardsGuideCategorySelect));
  });
});

test.describe('Visual — identity reveal ink, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  for (const [moment, ms] of REVEAL_INK_MOMENTS) {
    test(`werewolf avenger, ink ${moment}`, async ({ app }) => {
      await enterWerewolfFixtureRoom(app.page, werewolfAvengerViewingFixture('first'));
      await startIdentityReveal(app.page, '查看身份？', TESTIDS.roleCardModal);
      await freezeRevealEntrance(app.page, TESTIDS.roleCardModal, ms);
      await app.page.mouse.move(0, 0);
      await expectPage(app.page, `reveal-webkit-iphone-ink-${moment}`, { frozen: true });
    });

    // Every undercover face draws the same mystery figure under 「？？？」 (the blank's too).
    test(`undercover civilian, ink ${moment}`, async ({ app }) => {
      await enterFixtureRoom(
        app.page,
        'undercover',
        undercoverViewingFixture('civilian', UNDERCOVER_TEST_WORD_PAIR),
      );
      await startIdentityReveal(app.page, '查看词卡？', TESTIDS.undercoverWordModal);
      await freezeRevealEntrance(app.page, TESTIDS.undercoverWordModal, ms);
      await app.page.mouse.move(0, 0);
      await expectPage(app.page, `reveal-webkit-iphone-undercover-ink-${moment}`, {
        frozen: true,
      });
    });
  }
});
