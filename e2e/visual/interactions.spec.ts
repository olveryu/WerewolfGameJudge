import { roomReference } from '../../packages/web/preview/roomReferences';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { expectPinnedHomeHero } from '../helpers/home';
import { gotoWithRetry } from '../helpers/ui';
import { RoomPage } from '../pages/RoomPage';
import {
  expectHeldKeysReadable,
  expectPage,
  expectPagePressed,
  holdPressed,
  pressKeysIn,
  pressKeysOf,
  test,
} from './capture';
import { enterWerewolfNightFixtureRoom } from './roomFlows';
import { enterFixtureRoom } from './roomScene';

// A game key's press (docs/DESIGN.md「按下」): Spotmatch's symbol sinks inside its own position
// translate instead of scaling. The sink shows only with motion allowed.
test.describe('Visual — game keys pressed', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('spotmatch symbol pressed', async ({ app }) => {
    const { page } = app;
    const fixture = roomReference('spotmatch', 'ref-playing');
    if (!('ownOnlySymbolId' in fixture) || typeof fixture.ownOnlySymbolId !== 'number')
      throw new Error('Missing symbol in Spotmatch reference');
    await enterFixtureRoom(page, 'spotmatch', fixture);
    const symbol = page
      .getByTestId(TESTIDS.spotmatchOwnCard)
      .getByTestId(TESTIDS.spotmatchSymbol(fixture.ownOnlySymbolId));
    await symbol.hover();
    await page.mouse.down();
    // Held to the end: a release would send a claim the fixture room does not take.
    await expectPage(page, 'spotmatch-symbol-pressed', { avatars: true });
  });
});

/**
 * Press keys outside the gallery, held where they are used (`holdPressed`, the gallery's own
 * hold): each key family whose content or colour the gallery cannot show — call-site art, team
 * colours, inline rarity glows, aria-disabled and disabled-fieldset keys. Pages already captured
 * at rest elsewhere add their pressed capture to that test.
 */
test.describe('Visual — keys pressed at their call sites', () => {
  test('home cards pressed', async ({ app }) => {
    const { page } = app;
    await expect(page.getByTestId(TESTIDS.homeCreateRoomButton)).toBeEnabled();
    await expectPinnedHomeHero(page);
    await expectPagePressed(page, 'home-pressed', pressKeysIn(TESTIDS.homeScreenRoot), {
      avatars: true,
    });
  });

  test('game picker boxes pressed', async ({ app }) => {
    const { page } = app;
    await page.getByTestId(TESTIDS.homeCreateRoomButton).click();
    await expect(page.getByTestId(TESTIDS.gamePickerEntryPage)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'game-picker-entry-pressed',
      `[data-press][data-testid="${TESTIDS.gamePickerEntryBox('main')}"]`,
    );
    await page.getByTestId(TESTIDS.gamePickerEntryBox('main')).click();
    await expect(page.getByTestId(TESTIDS.gamePickerTierPage('main'))).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'game-picker-main-pressed',
      `[data-press][data-testid="${TESTIDS.gameModePickerOption('werewolf')}"]`,
    );
  });

  // The role cards with their faction tags (狼人, 神职): captured card by card, as the list is
  // longer than any window. Their skill tags (key colour on its 12% tint, 10px) miss AA at rest
  // on main (3.07–4.36), on the card face the press leaves unchanged: left out of the check.
  test('werewolf encyclopedia role cards pressed', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/game/werewolf/guide?initialTab=roles');
    const wolf = page.getByTestId(TESTIDS.encyclopediaRoleItem('wolf'));
    const seer = page.getByTestId(TESTIDS.encyclopediaRoleItem('seer'));
    await expect(wolf).toBeVisible();
    const keys = pressKeysOf(TESTIDS.encyclopediaRoleItem, 'wolf');
    await holdPressed(page, keys);
    await expect(wolf).toHaveScreenshot('werewolf-encyclopedia-role-wolf-pressed.png');
    await expect(seer).toHaveScreenshot('werewolf-encyclopedia-role-seer-pressed.png');
    await expectHeldKeysReadable(page, keys, '.encyclopedia-tag');
  });

  // The announcement tabs, the current one (更新日志) and another (意见反馈): captured tab by
  // tab, as the current tab lists the release notes, which change with every release.
  test('announcement tabs pressed', async ({ app }) => {
    const { page } = app;
    await expectPinnedHomeHero(page);
    await page.getByTestId(TESTIDS.homeAnnouncementButton).click();
    const changelogTab = page.getByTestId(TESTIDS.homeAnnouncementTab('changelog'));
    const feedbackTab = page.getByTestId(TESTIDS.homeAnnouncementTab('feedback'));
    await expect(changelogTab).toHaveAttribute('aria-selected', 'true');
    await feedbackTab.scrollIntoViewIfNeeded();
    await page.mouse.move(0, 0);
    const keys = pressKeysOf(TESTIDS.homeAnnouncementTab, 'feedback');
    await holdPressed(page, keys);
    await expect(changelogTab).toHaveScreenshot('announcement-tab-current-pressed.png');
    await expect(feedbackTab).toHaveScreenshot('announcement-tab-other-pressed.png');
    await expectHeldKeysReadable(page, keys);
  });

  // Background music off: the track rows sit in a disabled fieldset and take no press.
  test('music settings, tracks disabled, pressed', async ({ app }) => {
    const { page } = app;
    await gotoWithRetry(page, '/settings/music');
    const bgm = page.getByTestId(TESTIDS.musicBgmSwitch);
    await expect(bgm).toBeChecked();
    await bgm.click();
    await expect(bgm).not.toBeChecked();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'music-bgm-off-pressed',
      pressKeysOf(TESTIDS.musicBgmTrack, 'track'),
    );
  });

  // The treasure master's card picker: an available card and the unavailable wolf card
  // (aria-disabled, which still takes the press, #571).
  test('werewolf card picker with an unavailable card, pressed', async ({ app }) => {
    const { page } = app;
    await enterWerewolfNightFixtureRoom(page, roomReference('werewolf', 'ref-treasure'));
    await new RoomPage(page).actionZone
      .getByTestId(TESTIDS.stepInteractionButton('treasureMasterChoose'))
      .click();
    await expect(page.getByTestId(TESTIDS.stepCardPicker)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPagePressed(
      page,
      'werewolf-card-picker-pressed',
      pressKeysIn(TESTIDS.stepCardPicker),
      { avatars: true },
    );
  });

  test('pictionary drawing to guess, pressed', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'pictionary', roomReference('pictionary', 'ref-second'));
    await expect(page.getByTestId(TESTIDS.pictionaryDrawingImage)).toBeVisible();
    const keys = `[data-press][data-testid="${TESTIDS.pictionaryDrawingImageButton}"]`;
    await holdPressed(page, keys);
    await expectPage(page, 'pictionary-drawing-pressed', { avatars: true });
    // Only the Playground session clock is frozen. The browser clock remains live for axe.
    await expectHeldKeysReadable(page, keys);
  });

  // The number keys and clue cells in each team's colour: the host's own (blue) code, then the
  // other team's (purple) to intercept.
  for (const kind of ['decode', 'intercept'] as const) {
    test(`decrypto ${kind} keys pressed`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'decrypto', roomReference('decrypto', `ref-${kind}`));
      await expect(page.getByTestId(TESTIDS.decryptoSubmitGuess(kind))).toBeVisible();
      await expectPagePressed(
        page,
        `decrypto-${kind}-keys-pressed`,
        [
          pressKeysOf(TESTIDS.decryptoNumberOption, 1),
          pressKeysOf((index: number) => TESTIDS.decryptoGuessDigit(kind, index), 0),
        ].join(', '),
        { avatars: true },
      );
    });
  }

  // The host's tiebreak judgement rows (判对/判错 marks, the judged team's numbers), for each team.
  for (const turn of ['first', 'second'] as const) {
    test(`decrypto tiebreak judgement, ${turn} team, pressed`, async ({ app }) => {
      const { page } = app;
      await enterFixtureRoom(page, 'decrypto', roomReference('decrypto', `ref-${turn}`));
      await expect(page.getByTestId(TESTIDS.decryptoSubmitJudgement)).toBeVisible();
      await expectPagePressed(
        page,
        `decrypto-tiebreak-judge-${turn}-pressed`,
        pressKeysOf(TESTIDS.decryptoJudgement, 0),
        { avatars: true },
      );
    });
  }
});
