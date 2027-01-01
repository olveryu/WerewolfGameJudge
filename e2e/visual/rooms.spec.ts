import { type Locator, type Page } from '@playwright/test';

import { werewolfTwelveSeatNightFixture } from '../../packages/web/preview/room-fixtures';
import { roomReference } from '../../packages/web/preview/roomReferences';
import { TESTIDS } from '../../packages/web/src/testids';
import { expect } from '../fixtures/app.fixture';
import { suppressVersionAnnouncement } from '../helpers/home';
import { anySeatTestId, gotoWithRetry } from '../helpers/ui';
import { RoomPage } from '../pages/RoomPage';
import { expectPageArtDecoded } from './avatarShapeProbe';
import {
  expectFirstBallotHeading,
  expectPage,
  expectPagePressed,
  expectWholeTermsUnbroken,
  parkPointer,
  pressKeysIn,
  settleFiniteAnimations,
  test,
} from './capture';
import { enterWerewolfFixtureRoom, enterWerewolfNightFixtureRoom } from './roomFlows';
import { enterFixtureRoom } from './roomScene';

test.describe('Visual — fixed-data screens', () => {
  for (const summary of [false, true]) {
    test(`gacha keyboard scroll reaches the last ${summary ? 'summary row' : 'reward'}`, async ({
      page,
    }) => {
      const viewport = { width: 844, height: 390 };
      await page.setViewportSize(viewport);
      await suppressVersionAnnouncement(page);
      await gotoWithRetry(page, `/__bench/gacha-result${summary ? '?summary' : ''}`);
      const results = page.getByTestId(TESTIDS.gachaResults);
      const actions = page.getByTestId(TESTIDS.gachaActions);
      await expect(results).toBeVisible();
      await expectPageArtDecoded(page, true);
      await expect
        .poll(() => actions.evaluate((el) => el.contains(document.activeElement)))
        .toBe(true);
      await page.keyboard.press('Shift+Tab');
      await expect(results).toBeFocused();
      expect(await results.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await page.keyboard.press('End');
      await expect
        .poll(() => results.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop))
        .toBeLessThanOrEqual(1);
      const bottom = await results.evaluate((el) => el.getBoundingClientRect().bottom);
      const keys = await actions.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return { top, bottom };
      });
      expect(bottom).toBeLessThanOrEqual(keys.top);
      expect(keys.bottom).toBeLessThanOrEqual(viewport.height);
      await page.keyboard.press('Tab');
      expect(await actions.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    });
  }

  test('gacha pack result', async ({ page }) => {
    await suppressVersionAnnouncement(page);
    await gotoWithRetry(page, '/__bench/gacha-result');
    await expect(page.getByTestId(TESTIDS.gachaResultBenchRoot)).toBeAttached();
    await expectPageArtDecoded(page, true);
    await expect(page).toHaveScreenshot('gacha-five-pack.png');
  });
});

/** Whether a press at the centre of `target` lands on it (or inside it): nothing is drawn over it. */
async function takesPressAtCentre(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return top !== null && element.contains(top);
  });
}

/**
 * Whether `target` is drawn on top at its centre. A modal layer turns pointer events off on every
 * layer beneath it (`@zag-js/dismissable`), so hit testing falls through a lower layer that is
 * drawn over the target: the press lands while the target is hidden. With pointer events forced
 * on for the measurement, `elementFromPoint` follows paint order alone.
 */
async function drawnOnTopAtCentre(target: Locator): Promise<boolean> {
  return target.evaluate((element) => {
    const probe = document.createElement('style');
    probe.textContent = '* { pointer-events: auto !important; }';
    document.head.append(probe);
    const box = element.getBoundingClientRect();
    const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    probe.remove();
    return top !== null && element.contains(top);
  });
}

/**
 * Overlays stack in the order they opened, whatever their placement (AppDialog.css, Ark UI's
 * z-index guide): a confirmation asked from the full-screen role introduction stands over it, and
 * any open overlay covers the assistant bubble until it closes.
 */
/**
 * From the werewolf configuration's role introduction, AI 攻略 asks its confirmation over the
 * introduction, and the assistant then opens over the configuration: the overlay opened last is
 * drawn on top (AppDialog.css), measured by paint order as well as by press, then shot as `shot`.
 */
async function expectAskAiStacksOverIntro(page: Page, shot: string): Promise<void> {
  // The assistant bubble is mounted by the production app shell outside the game.
  await enterWerewolfNightFixtureRoom(page, werewolfTwelveSeatNightFixture());
  const bubble = page.getByTestId(TESTIDS.assistantBubble);
  await expect
    .poll(() => takesPressAtCentre(bubble), 'the bubble takes a press over the room')
    .toBe(true);

  await new RoomPage(page).clickRoomAction(TESTIDS.roomConfigurationButton);
  const seer = page.getByTestId(TESTIDS.boardInfoRoleChip('seer'));
  await expect(seer).toBeVisible();
  expect(await drawnOnTopAtCentre(bubble), 'the open configuration covers the bubble').toBe(false);

  await seer.click();
  await expect(page.getByTestId(TESTIDS.roleCardName)).toHaveText('预言家');
  await page.getByTestId(TESTIDS.roleIntroAskAIButton).click();
  const confirmation = page.getByTestId(TESTIDS.alertModal);
  await expect(confirmation.getByTestId(TESTIDS.alertTitle)).toHaveText(
    '让 AI 分析「预言家」的玩法？',
  );
  const confirm = confirmation.getByTestId(TESTIDS.alertButton(1));
  await expect(confirm).toHaveText('确定');
  expect(
    await drawnOnTopAtCentre(confirm),
    'the confirmation is drawn over the role introduction',
  ).toBe(true);
  expect(await takesPressAtCentre(confirm), 'the confirmation takes a press').toBe(true);
  await parkPointer(page);
  await expectPage(page, shot, { avatars: true });

  await confirm.click();
  const assistantWindow = page.getByTestId(TESTIDS.assistantWindow);
  await expect(assistantWindow).toBeVisible();
  await expect(page.getByTestId(TESTIDS.roleCardModal)).toBeHidden();
  expect(
    await drawnOnTopAtCentre(assistantWindow),
    'the assistant opens over the configuration it was asked from',
  ).toBe(true);
}

test.describe('Visual — overlay stacking', () => {
  test('werewolf configuration, AI 攻略 asks over the role introduction', async ({ app }) => {
    await expectAskAiStacksOverIntro(app.page, 'werewolf-config-intro-ask-ai-confirm');
  });
});

/** The same stack under WebKit (the iPhone WeChat web view's engine), where the bug was seen. */
test.describe('Visual — overlay stacking, WebKit iPhone', { tag: '@webkit-iphone' }, () => {
  test('werewolf configuration, AI 攻略 asks over the role introduction, WebKit', async ({
    app,
  }) => {
    await expectAskAiStacksOverIntro(
      app.page,
      'werewolf-webkit-iphone-config-intro-ask-ai-confirm',
    );
  });
});

test.describe('Visual — fixed-state rooms', () => {
  test('werewolf 12-seat night', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, roomReference('werewolf', 'ref-night'));
    await expectPage(app.page, 'werewolf-night-12', { avatars: true });
  });

  test('werewolf seer choosing', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, roomReference('werewolf', 'ref-seer'));
    await expect(app.page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-seer-choosing', { avatars: true });
  });

  test('werewolf seer result', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, roomReference('werewolf', 'ref-result'));
    await expect(app.page.getByTestId(TESTIDS.roomActionZoneAcknowledge)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-seer-result', { avatars: true });
  });

  test('werewolf witch', async ({ app }) => {
    await enterWerewolfNightFixtureRoom(app.page, roomReference('werewolf', 'ref-witch'));
    await expect(app.page.getByTestId(TESTIDS.roomActionZonePortrait)).toBeVisible();
    await expectPage(app.page, 'werewolf-night-witch', { avatars: true });
  });

  // The witch's second state: a seat tapped, its confirmation asked in place of the potion keys.
  test('werewolf witch, seat picked', async ({ app }) => {
    const { page } = app;
    await enterWerewolfNightFixtureRoom(page, roomReference('werewolf', 'ref-witch'));
    // Poison is the step's only seat action, so it is live on the seats (night-driver.ts).
    const tile = new RoomPage(page).getSeatTile(3);
    await expect(tile).toHaveAttribute('data-inert', 'false');
    await tile.click();
    await expect(page.getByTestId(TESTIDS.roomActionZonePromptTitle)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-night-witch-picked', { avatars: true });
  });

  // The host's closing flow, steps 1 (昨夜信息) and 2 (授权查看复盘, the review still locked).
  for (const step of [1, 2] as const) {
    test(`werewolf ended, closing step ${step}`, async ({ app }) => {
      await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', `ref-closing${step}`));
      await expect(app.page.getByTestId(TESTIDS.roomActionZoneLookups)).toBeVisible();
      await expectPage(app.page, `werewolf-ended-step-${step}`, { avatars: true });
    });
  }

  // 授权查看复盘 on twelve seats in the iPhone 13 visible area (390×664, as the WebKit project): the
  // eleven grantable seats outgrow the decision card, which scrolls them as one column with its
  // keys. Scrolled to its end, the last seat sits wholly above the keys and takes the press.
  test('werewolf ended, review access dialog scrolled to its end', async ({ app }) => {
    const { page } = app;
    await page.setViewportSize({ width: 390, height: 664 });
    await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-closing2'));
    await new RoomPage(page).actionZone.getByTestId(TESTIDS.shareReviewButton).click();
    const card = page.getByTestId(TESTIDS.shareReviewModal);
    await expect(card).toBeVisible();
    const overflow = await card.evaluate((element) => element.scrollHeight - element.clientHeight);
    expect(overflow, 'eleven seats outgrow the card at 390×664').toBeGreaterThan(0);
    await card.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    const lastSeat = card.getByTestId(anySeatTestId(TESTIDS.shareReviewSeat)).last();
    const seatBox = await lastSeat.boundingBox();
    const confirmBox = await page.getByTestId(TESTIDS.shareReviewConfirmButton).boundingBox();
    if (seatBox === null || confirmBox === null) {
      throw new Error('[FAIL-FAST] The last seat or the confirm key is not rendered');
    }
    expect(seatBox.y + seatBox.height).toBeLessThanOrEqual(confirmBox.y);
    expect(await takesPressAtCentre(lastSeat), 'the last seat takes a press at its centre').toBe(
      true,
    );
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-ended-review-access-end', { avatars: true });
  });

  // Four endgame lookups at phone and unfolded widths. Configuration lives only in the menu.
  for (const width of [390, 360, 720] as const) {
    test(`werewolf ended with a sheriff at ${width}px`, async ({ app }) => {
      if (width !== 390) await app.page.setViewportSize({ width, height: 780 });
      await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', 'ref-sheriffEnded'));
      const lookups = app.page.getByTestId(TESTIDS.roomActionZoneLookups);
      for (const cell of [
        TESTIDS.roomViewIdentityButton,
        TESTIDS.lastNightInfoButton,
        TESTIDS.sheriffDetailsButton,
        TESTIDS.roomReviewOpenButton,
      ]) {
        await expect(lookups.getByTestId(cell)).toBeVisible();
      }
      await expect(lookups.getByTestId(TESTIDS.roomConfigurationButton)).toHaveCount(0);
      const room = new RoomPage(app.page);
      const menu = await room.openMenu();
      await expect(app.page.getByTestId(TESTIDS.roomConfigurationButton)).toHaveCount(1);
      await expect(menu.getByTestId(TESTIDS.roomConfigurationButton)).toBeVisible();
      await room.closeMenu();
      await room.expectMenuClosed();
      await expect(lookups).toBeVisible();
      await expectPage(app.page, `werewolf-ended-sheriff-${width}`, { avatars: true });
    });
  }

  // The host's own moves under the first vote: 自爆结束竞选 is a danger key of the action zone (the
  // host task's move), never a menu row; this is where the host meets it.
  test('werewolf sheriff first vote, the host moves', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-sheriff'));
    await expect(
      new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffSelfDestructButton),
    ).toBeVisible();
    await expectWholeTermsUnbroken(page);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-sheriff-vote-host', { avatars: true });
    await expectFirstBallotHeading(page);
    // The action zone's tiers held: awaited (选择投票), emphasized (查看昨夜信息), the locked
    // secondary (授权查看复盘), the irrevocable red outline (自爆结束竞选) and the lookup bar.
    await expectPagePressed(
      page,
      'werewolf-sheriff-vote-host-pressed',
      pressKeysIn(TESTIDS.roomActionZone),
      { avatars: true },
    );
  });

  test('werewolf sheriff vote dialog', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-sheriff'));
    await new RoomPage(page).actionZone.getByTestId(TESTIDS.sheriffOpenVoteButton).click();
    await expect(page.getByTestId(TESTIDS.sheriffVoteDialog)).toBeVisible();
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-sheriff-vote-dialog', { avatars: true });
  });

  // The notepad dialog: its AI analysis and clear keys share one footer row of equal-width md keys.
  test('werewolf notepad dialog', async ({ app }) => {
    const { page } = app;
    await enterWerewolfFixtureRoom(page, roomReference('werewolf', 'ref-maskedDay'));
    await new RoomPage(page).clickRoomAction(TESTIDS.werewolfNotepadButton);
    await expect(page.getByTestId(TESTIDS.werewolfNotepadVoteNotes)).toBeVisible();
    const analyse = page.getByTestId(TESTIDS.werewolfNotepadAnalyse);
    const clear = page.getByTestId(TESTIDS.werewolfNotepadClear);
    await expect(analyse).toHaveText('AI分析');
    await expect(clear).toHaveText('清除笔记');
    await settleFiniteAnimations(page);
    const [left, right] = await Promise.all([analyse.boundingBox(), clear.boundingBox()]);
    if (!left || !right) throw new Error('Both notepad actions must be visible');
    expect(left.y).toBe(right.y);
    expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    await page.mouse.move(0, 0);
    await expectPage(page, 'werewolf-notepad-dialog', { avatars: true });
  });

  // The masked man's 查看负伤状态 through the day: tonal in the upper tier beside the election's
  // 报名上警 (用户 2026-12-05 19:46/20:00).
  test('werewolf day, personal view during the sheriff election', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', 'ref-maskedDay'));
    const zone = new RoomPage(app.page).actionZone;
    await expect(zone.getByTestId(TESTIDS.personalDaytimeViewButton('maskedMan'))).toBeVisible();
    await expect(zone.getByTestId(TESTIDS.sheriffRegisterButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-day-sheriff-personal-view', { avatars: true });
  });

  // The masked man's 查看负伤状态 once ended: a secondary key of the upper tier (用户 2026-12-05).
  test('werewolf ended, personal view', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', 'ref-masked'));
    await expect(
      new RoomPage(app.page).actionZone.getByTestId(TESTIDS.personalDaytimeViewButton('maskedMan')),
    ).toBeVisible();
    await expectPage(app.page, 'werewolf-ended-personal-view', { avatars: true });
    // An available secondary of the upper tier (查看负伤状态) held, with the lookup bar.
    await expectPagePressed(
      app.page,
      'werewolf-ended-personal-view-pressed',
      pressKeysIn(TESTIDS.roomActionZone),
      { avatars: true },
    );
  });

  test('werewolf ended', async ({ app }) => {
    await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', 'ref-ended'));
    await expect(app.page.getByTestId(TESTIDS.roomReviewOpenButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-ended', { avatars: true });
  });

  // Two secondary keys share a 360px row at equal widths, each label on one line.
  test('werewolf ended at 360px', async ({ app }) => {
    await app.page.setViewportSize({ width: 360, height: 780 });
    await enterWerewolfFixtureRoom(app.page, roomReference('werewolf', 'ref-ended'));
    await expect(app.page.getByTestId(TESTIDS.roomReviewOpenButton)).toBeVisible();
    await expectPage(app.page, 'werewolf-ended-360', { avatars: true });
  });

  test('avalon room', async ({ app }) => {
    await enterFixtureRoom(app.page, 'avalon', roomReference('avalon', 'ref-nomination'));
    await expectPage(app.page, 'avalon-room', { avatars: true });
  });

  test('avalon review', async ({ app }) => {
    const room = await enterFixtureRoom(app.page, 'avalon', roomReference('avalon', 'ref-ended'));
    await expectPage(app.page, 'avalon-ended', { avatars: true });
    await room.clickRoomAction(TESTIDS.roomReviewOpenButton);
    await expect(app.page.getByTestId(TESTIDS.roomReviewDialog)).toContainText('坏人获胜');
    await expectPage(app.page, 'avalon-review', { avatars: true });
  });

  test('avalon early strike, picking', async ({ app }) => {
    const room = await enterFixtureRoom(
      app.page,
      'avalon',
      roomReference('avalon', 'ref-assassin'),
    );
    await room.clickRoomAction(TESTIDS.avalonEarlyStrike);
    await expect(app.page.getByTestId(TESTIDS.roomActionZoneCancel)).toBeVisible();
    await app.page.mouse.move(0, 0);
    await expectPage(app.page, 'avalon-early-strike', { avatars: true });
  });

  // The president's directed power picks its target straight on the seats (no key opens it).
  test('secrethitler president picks a target', async ({ app }) => {
    await enterFixtureRoom(
      app.page,
      'secrethitler',
      roomReference('secrethitler', 'ref-executive'),
    );
    await expect(app.page.getByTestId(TESTIDS.roomActionZone)).toBeVisible();
    await expectPage(app.page, 'secrethitler-executive', { avatars: true });
  });

  test('secrethitler vote dialog', async ({ app }) => {
    await enterFixtureRoom(app.page, 'secrethitler', roomReference('secrethitler', 'ref-voting'));
    await expect(app.page.getByTestId(TESTIDS.secrethitlerVoteYes)).toBeVisible();
    await expectPage(app.page, 'secrethitler-vote-dialog', { avatars: true });
  });

  test('secrethitler legislative dialog', async ({ app }) => {
    await enterFixtureRoom(
      app.page,
      'secrethitler',
      roomReference('secrethitler', 'ref-legislative'),
    );
    await expect(app.page.getByTestId(TESTIDS.secrethitlerActionModal)).toBeVisible();
    await expectPage(app.page, 'secrethitler-legislative-dialog', { avatars: true });
  });

  test('secrethitler policy peek dialog', async ({ app }) => {
    const { page } = app;
    await enterFixtureRoom(page, 'secrethitler', roomReference('secrethitler', 'ref-peek'));
    await page.getByTestId(TESTIDS.secrethitlerGameAction).click();
    const view = page.getByTestId(TESTIDS.roomActionZoneConfirm);
    await expect(view).toHaveText('查看');
    // The zone's confirm key ignores presses until it arms (e2e/helpers/README.md, undercover.spec.ts).
    await expect(view).toHaveAttribute('data-armed', 'true');
    await view.click();
    await expect(page.getByTestId(TESTIDS.secrethitlerPolicyPeekModal)).toBeVisible();
    await expectPage(page, 'secrethitler-peek-dialog', { avatars: true });
  });

  test('drawguess answering', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-drawing'));
    await expectPage(app.page, 'drawguess-answering', { avatars: true });
  });

  // The host has sent the drawer a flower: the small sent key keeps its colour, the others lie flat.
  test('drawguess answering, reacted', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-reacted'));
    await expectPage(app.page, 'drawguess-answering-reacted', { avatars: true });
  });

  // The shared ranking in its rooms: this round's board, the final rankings.
  test('drawguess round end', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-round'));
    // The thumbnail turns into the stored drawing (and gains its fullscreen key) once it loads.
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end', { avatars: true });
  });

  // The host has sent the drawer a flower: the sent key keeps its colour, the other two lie flat.
  test('drawguess round end, reacted', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-flower'));
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end-reacted', { avatars: true });
  });

  // The drawer, who cannot react to their own drawing: all three keys lie flat.
  test('drawguess round end, drawer', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-drawer'));
    const picture = app.page.getByTestId(TESTIDS.drawGuessRoundPicture);
    await expect
      .poll(() =>
        picture.evaluate(
          (element) => element instanceof HTMLImageElement && element.naturalWidth > 0,
        ),
      )
      .toBe(true);
    await expectPage(app.page, 'drawguess-round-end-drawer', { avatars: true });
  });

  test('drawguess ended', async ({ app }) => {
    await enterFixtureRoom(app.page, 'drawguess', roomReference('drawguess', 'ref-ended'));
    await expectPage(app.page, 'drawguess-ended', { avatars: true });
  });

  test('spotmatch ended', async ({ app }) => {
    await enterFixtureRoom(app.page, 'spotmatch', roomReference('spotmatch', 'ref-ended'));
    await expectPage(app.page, 'spotmatch-ended', { avatars: true });
  });
});
