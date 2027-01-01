import { AVALON_NIGHT_VIEW_ACTION_KEY } from '@game-judge/game-engine/games/avalon/public';
import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import {
  BGM_PLAYBACK_START_MS,
  BROADCAST_SETTLE_MS,
  ROUTE_CHUNK_LOAD_MS,
  TIMED_ADVANCE_MS,
} from '../helpers/budgets';
import {
  awaitCommit,
  awaitNarrationReleased,
  type CommitReceipt,
  markBeforeNarration,
} from '../helpers/command-frames';
import { confirmPrompt, expectRecognitionSeats, pressPromptButton } from '../helpers/prompts';
import { anySeatTestId } from '../helpers/ui';
import { HomePage } from '../pages/HomePage';
import { RoomPage } from '../pages/RoomPage';

const ANY_SEAT_TILE = anySeatTestId(TESTIDS.seatTile);
const ANY_LADY_MARKER = anySeatTestId((seat) => TESTIDS.seatMarker(seat, 'lady'));

/**
 * Avalon 首个 e2e spec：10 人真人局一局全覆盖（用户 2026-10-15 定版脚本）。
 *
 * - 10 个独立 browser context、零 bot：不填充、不接管，角色随机发放，
 *   驱动侧一律从每个 context 自己的角色卡读本人角色后按角色行动。
 * - 投票模式用公投（public）：结算面板逐人亮票，可逐座断言票型。
 * - 脚本：夜晚三步 → 任务一（首提案否决验轮转、次提案通过）→ 任务二失败
 *   → 湖仙查验一（验令牌转移）→ 任务三成功 → 湖仙查验二 → 任务四保护轮
 *   （一票失败仍成功、第三胜）→ 刺客指认梅林、坏人翻盘终局。
 *
 * Waits: every key that submits a command goes through awaitCommit and the UI assertion after
 * it carries the receipt; another page's change waits on that receipt plus BROADCAST_SETTLE_MS;
 * the vote / quest settlement is two server countdowns (SETTLE_COUNTDOWN_MS each: collect →
 * result, result → next phase), so the result panel is asserted on the page whose receipt armed
 * it and every page then asserts the next phase. Narration is queued only at night
 * (engine.ts beginGame, domain/nightProgression.ts), so only night waits use the host's release.
 */

test.setTimeout(1_200_000);

const PLAYER_COUNT = 10;
const VIEWPORT = { width: 1280, height: 900 };

/** The header's phase anchor: `data-phase` is `state.phase.kind` (avalonRoomAdapter.ts:941). */
type AvalonPhase =
  | 'lobby'
  | 'viewing'
  | 'night'
  | 'nominate'
  | 'vote'
  | 'voteResult'
  | 'quest'
  | 'questResult'
  | 'lady'
  | 'assassin'
  | 'ended';

async function expectPhase(page: Page, phase: AvalonPhase, budgetMs: number): Promise<void> {
  await new RoomPage(page).expectPhase(phase, budgetMs);
}

/** Whether any captured BGM element is really playing (resource loaded, decoded and advancing). */
function isBgmPlaying(elements: Set<HTMLMediaElement>): boolean {
  return [...elements].some(
    (audio) => !audio.paused && audio.currentTime > 0 && audio.error === null,
  );
}

test('Avalon host tools, real BGM playback and abort preserve the room', async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const fixture = await createPlayerContexts(browser, 2);
  const hostPage = fixture.pages[0];
  const spectatorPage = fixture.pages[1]!;
  const hostRoom = new RoomPage(hostPage);
  const spectatorRoom = new RoomPage(spectatorPage);
  const [hostAudio, spectatorAudio] = await Promise.all(
    fixture.pages.map((page) =>
      page.evaluateHandle(() => {
        const elements = new Set<HTMLMediaElement>();
        // Only BGM routes a media element through Web Audio. Both music and narration can use
        // blob URLs, so neither the URL scheme nor a filename extension identifies the track.
        // eslint-disable-next-line @typescript-eslint/unbound-method -- Forwarded below with its original receiver.
        const createSource = AudioContext.prototype.createMediaElementSource;
        AudioContext.prototype.createMediaElementSource = function (this: AudioContext, element) {
          const source = createSource.call(this, element);
          elements.add(element);
          return source;
        };
        return elements;
      }),
    ),
  );
  if (hostAudio === undefined || spectatorAudio === undefined)
    throw new Error('expected two audio probes');

  try {
    await test.step('Create a bot room and open existing music settings', async () => {
      await hostPage.setViewportSize(VIEWPORT);
      await new HomePage(hostPage).clickCreateRoom('avalon');
      await hostPage.getByTestId(TESTIDS.gameConfigSubmit('avalon')).click();
      await hostRoom.waitForReady('created');
      await spectatorRoom.joinViaCode(await hostRoom.getRoomCode());
      await expect(spectatorPage.getByTestId(TESTIDS.bgmToggleButton)).toHaveCount(0);
      await spectatorRoom.expectRoomActionAbsent(TESTIDS.roomMusicSettingsButton);
      await hostRoom.clickRoomAction(TESTIDS.roomMusicSettingsButton);
      const godfatherTrack = hostPage.getByTestId(TESTIDS.musicBgmTrack('theGodfatherWaltz'));
      await expect(godfatherTrack).toContainText('The Godfather Waltz');
      await godfatherTrack.click();
      await hostPage.getByTestId(TESTIDS.roomDialogCloseButton).click();
    });
    // 填充机器人 → room.seat.fillBots (roomSeatCommandClient.ts:73).
    const filled = await hostRoom.clickRoomActionAndConfirm(
      TESTIDS.roomFillBotsButton,
      '填充机器人？',
      'room.seat.fillBots',
    );
    await expect(
      hostRoom.actionZone.getByTestId(TESTIDS.assignRolesButton),
      filled.uiMessage('分配角色 enabled once every seat is filled'),
    ).toBeEnabled();
    const tiles = hostPage.getByTestId(ANY_SEAT_TILE);
    const seatsBefore = await tiles.allTextContents();
    // The host is not seated (bots fill every seat), so there is no 查看身份 to wait for.
    const assigned = await hostRoom.clickRoomActionAndConfirm(
      TESTIDS.assignRolesButton,
      '分配角色？',
      'avalon.roles.assign',
    );
    const markBotsViewed = await hostRoom.roomAction(TESTIDS.roomMarkBotsViewedButton);
    await expect(markBotsViewed, assigned.uiMessage('标记机器人已查看 offered')).toHaveText(
      '标记机器人已查看',
    );
    await markBotsViewed.click();
    // avalonRoomAdapter.ts:790.
    await confirmPrompt(hostPage, '标记机器人已查看？', 'avalon.bots.markAllBotsViewed');
    await hostRoom.expectMenuClosed();
    // 开始游戏 queues the night-start narration (engine.ts beginGame); the management keys stay
    // locked until the host acknowledges it (avalonRoomAdapter.ts:744).
    const beginMark = await markBeforeNarration(hostPage);
    await hostRoom.startGame();

    await test.step('Auto-play actual music, then preserve a manual pause across a night step', async () => {
      await expect(hostPage.getByTestId(TESTIDS.bgmToggleButton)).toHaveAccessibleName('暂停音乐');
      await expect
        .poll(() => hostAudio.evaluate(isBgmPlaying), { timeout: BGM_PLAYBACK_START_MS })
        .toBe(true);
      expect(await spectatorAudio.evaluate((elements) => elements.size)).toBe(0);
      await testInfo.attach('actual-bgm-playback', {
        body: JSON.stringify(
          await hostAudio.evaluate((elements) =>
            [...elements].map((audio) => ({
              src: audio.currentSrc,
              currentTime: audio.currentTime,
              paused: audio.paused,
            })),
          ),
        ),
        contentType: 'application/json',
      });
      await hostPage.getByTestId(TESTIDS.bgmToggleButton).click();
      await expect
        .poll(() => hostAudio.evaluate((elements) => [...elements].every((audio) => audio.paused)))
        .toBe(true);
      await awaitNarrationReleased(hostPage, beginMark);
      const markBots = await hostRoom.roomAction(TESTIDS.roomMarkBotsConfirmedButton);
      await expect(markBots).toBeEnabled();
      await expect(markBots).toHaveText('标记机器人已确认');
      for (const viewport of [VIEWPORT, { width: 360, height: 800 }]) {
        await hostPage.setViewportSize(viewport);
        // The host's tools are rows of the menu; each must fit the viewport on a small phone.
        await expect(markBots).toBeInViewport({ ratio: 1 });
        const restartRow = hostRoom.menu.getByTestId(TESTIDS.restartButton);
        await restartRow.scrollIntoViewIfNeeded();
        await expect(restartRow).toBeInViewport({ ratio: 1 });
        await markBots.scrollIntoViewIfNeeded();
        expect(
          await hostPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBe(true);
        await testInfo.attach(`host-tools-${viewport.width}`, {
          body: await hostPage.screenshot(),
          contentType: 'image/png',
        });
      }
      // Every step-1 participant is a bot, so the confirmation settles step 1 at once and queues
      // the step-2 narration in the same decision (engine.ts decideAvalonCommand).
      const stepMark = await markBeforeNarration(hostPage);
      await markBots.click();
      // avalonRoomAdapter.ts:815.
      const confirmed = await confirmPrompt(
        hostPage,
        '标记机器人已确认？',
        'avalon.bots.markAllBotsGroupConfirmed',
      );
      await hostRoom.expectMenuClosed();
      await expect(
        hostPage.getByTestId(TESTIDS.roomProgressIndicator),
        confirmed.uiMessage('the night moved to step 2'),
      ).toContainText('2 / 3 步');
      await expect(hostPage.getByTestId(TESTIDS.bgmToggleButton)).toHaveAccessibleName('播放音乐');
      await hostPage.getByTestId(TESTIDS.bgmToggleButton).click();
      await expect
        .poll(() => hostAudio.evaluate(isBgmPlaying), { timeout: BGM_PLAYBACK_START_MS })
        .toBe(true);
      await awaitNarrationReleased(hostPage, stepMark);
    });

    await test.step('Restart through confirmation, retaining bots and stopping music', async () => {
      await expect(await hostRoom.roomAction(TESTIDS.restartButton)).toBeEnabled();
      // avalon.game.restart (avalonRoomAdapter.ts:764) through the shared restart flow.
      const restarted = await hostRoom.returnToLobby();
      await hostRoom.expectPhase('lobby', restarted);
      await expect(hostPage.getByTestId(TESTIDS.bgmToggleButton)).toHaveCount(0);
      await expect
        .poll(() => hostAudio.evaluate((elements) => [...elements].every((audio) => audio.paused)))
        .toBe(true);
      await expect(hostRoom.actionZone.getByTestId(TESTIDS.assignRolesButton)).toBeEnabled();
      await hostRoom.expectRoomActionAbsent(TESTIDS.restartButton);
      await expect(tiles).toHaveText(seatsBefore);
      // The spectator sees the restart as a broadcast of the host's receipt.
      await expectPhase(spectatorPage, 'lobby', BROADCAST_SETTLE_MS);
      await expect(spectatorPage.getByTestId(TESTIDS.bgmToggleButton)).toHaveCount(0);
    });
  } finally {
    await closeAll(fixture);
  }
});

const ROLE_NAMES = [
  '派西维尔',
  '莫德雷德',
  '梅林',
  '忠臣',
  '莫甘娜',
  '刺客',
  '奥伯伦',
  '爪牙',
] as const;
type RoleName = (typeof ROLE_NAMES)[number];

const EVIL_ROLES: ReadonlySet<RoleName> = new Set(['莫甘娜', '刺客', '莫德雷德', '奥伯伦', '爪牙']);
const GOOD_ROLES: ReadonlySet<RoleName> = new Set(['梅林', '派西维尔', '忠臣']);

type Ballot = 'approve' | 'reject';
type Play = 'success' | 'fail';

// ---------------------------------------------------------------------------
// Seat-marker and settlement helpers
// ---------------------------------------------------------------------------

/** The one seat wearing the `kind` marker on `page`; throws unless exactly one does. */
async function findMarkedSeat(page: Page, kind: 'leader' | 'lady'): Promise<number> {
  const markedSeats: number[] = [];
  for (let seat = 0; seat < PLAYER_COUNT; seat += 1) {
    if ((await page.getByTestId(TESTIDS.seatMarker(seat, kind)).count()) === 1) {
      markedSeats.push(seat);
    }
  }
  const [markedSeat] = markedSeats;
  if (markedSeats.length !== 1 || markedSeat === undefined) {
    throw new Error(`expected one ${kind} marker, found seats [${markedSeats.join(', ')}]`);
  }
  return markedSeat;
}

/**
 * A settlement: the last vote / play arms the collect countdown (engine.ts castVote / playQuest,
 * decideSettleCountdownArm); at its expiry the result phase opens with a second countdown
 * (armResultCountdown) and the next phase follows. The result panel lives only in that second
 * window, so its content is asserted on `windowPage` — the page whose receipt armed the first
 * countdown — and every page then asserts the phase after the window.
 */
async function expectSettlement(
  pages: readonly Page[],
  windowPage: Page,
  kind: 'vote' | 'quest',
  assertPanel: (page: Page) => Promise<void>,
  nextPhase: AvalonPhase,
): Promise<void> {
  await expect(windowPage.getByTestId(TESTIDS.avalonResultPanel(kind))).toBeVisible({
    timeout: TIMED_ADVANCE_MS,
  });
  await assertPanel(windowPage);
  // The window page has seen the result phase open, so each page reaches the next phase within
  // the second countdown plus its broadcast.
  for (const page of pages) {
    await expectPhase(page, nextPhase, TIMED_ADVANCE_MS);
    await expect(page.getByTestId(TESTIDS.avalonResultPanel(kind))).toBeHidden();
  }
}

// ---------------------------------------------------------------------------
// Role capture (viewing stage)
// ---------------------------------------------------------------------------

/** Open the own role card, read its role name, dismiss; throws on an unknown name. */
async function viewAndCaptureRole(room: RoomPage): Promise<RoleName> {
  const displayName = await room.viewRoleAndCapture();
  const roleName = ROLE_NAMES.find((name) => name === displayName);
  if (roleName === undefined) throw new Error(`Role card shows an unknown role: ${displayName}`);
  return roleName;
}

// ---------------------------------------------------------------------------
// Night
// ---------------------------------------------------------------------------

const NIGHT_INFO_BUTTON = TESTIDS.stepInteractionButton(AVALON_NIGHT_VIEW_ACTION_KEY);

/**
 * Drive one night participant: bottom 查看{步骤名} → confirm → assert what they see → 知道了.
 * 查看 sends nothing; 知道了 is the step's answer key and submits `avalon.step.submit`. The key
 * renders only after the step's narration has played (shared narration lock), so the caller has
 * reached the step's sync point (the host's narration release) and the key reaches this page as a
 * broadcast.
 */
async function confirmNightInfo(
  page: Page,
  expectedTitle: string,
  expectedSeats: readonly number[],
): Promise<CommitReceipt> {
  const infoButton = page.getByTestId(NIGHT_INFO_BUTTON);
  await expect(infoButton).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
  await infoButton.click();
  await pressPromptButton(page, {
    title: `查看${expectedTitle}？`,
    buttonIndex: 1,
    buttonLabel: '查看',
    command: null,
  });
  await expectRecognitionSeats(page, expectedTitle, expectedSeats);
  return await pressPromptButton(page, {
    title: expectedTitle,
    buttonIndex: 0,
    buttonLabel: '知道了',
    command: 'avalon.step.submit',
  });
}

/**
 * The step's last participant: its submit settles the step and queues the next narration batch
 * in the same decision (engine.ts decideAvalonCommand → nightProgression.ts), so the next step is
 * reached once the host has acknowledged that batch.
 */
async function confirmLastNightInfo(
  host: Page,
  page: Page,
  expectedTitle: string,
  expectedSeats: readonly number[],
): Promise<void> {
  const since = await markBeforeNarration(host);
  await confirmNightInfo(page, expectedTitle, expectedSeats);
  await awaitNarrationReleased(host, since);
}

// ---------------------------------------------------------------------------
// Nomination / vote / quest
// ---------------------------------------------------------------------------

/**
 * The leader picks the team in two stages. The caller has asserted the nominate phase on the
 * leader's and the observer's pages. Opening / editing the picker is local; its confirm key
 * closes it and submits `avalon.team.preselect` / `avalon.team.propose`
 * (useAvalonRoomState.ts:296-314).
 */
async function pickTeam(
  pages: Page[],
  leaderSeat: number,
  team: readonly number[],
  shouldCaptureLayout: boolean,
) {
  const leaderPage = pages[leaderSeat]!;
  await new RoomPage(leaderPage).closeMenu();
  // 组队选人只在 modal 里做：板子点选已停用，modal 本地选择在确认前
  // 不落服务端、不向全房显示；确认后服务端回声才是全房可见的阵容。
  const observerSeat = (leaderSeat + 1) % PLAYER_COUNT;
  const observerPage = pages[observerSeat]!;
  // 改选探针座位：不在最终队伍里，用于取消探针与最终改选探针。
  const probeSeat = Array.from({ length: PLAYER_COUNT }, (_, seat) => seat).find(
    (seat) => seat !== leaderSeat && !team.includes(seat),
  );
  if (probeSeat === undefined) throw new Error('pickTeam: no probe seat outside the team');
  const pickModal = leaderPage.getByTestId(TESTIDS.avalonTeamPickModal);
  const pickRow = (seat: number) => leaderPage.getByTestId(TESTIDS.avalonTeamPickRow(seat));
  const pickCount = leaderPage.getByTestId(TESTIDS.avalonTeamPickCount);
  const pickConfirm = leaderPage.getByTestId(TESTIDS.avalonTeamPickConfirm);

  // 两段式组队：先预选——modal 取消探针：勾选后取消，板子与观察者
  // 页面都不应出现任何队员徽标（取消不发命令）。
  const preselect = leaderPage.getByTestId(TESTIDS.avalonNominatePreselect);
  await expect(preselect).toBeEnabled();
  await preselect.click();
  await expect(pickModal).toBeVisible();
  await pickRow(probeSeat).click();
  await expect(pickCount).toContainText(`已选 1/${team.length}`);
  await leaderPage.getByTestId(TESTIDS.avalonTeamPickCancel).click();
  await expect(pickModal).toBeHidden();
  await expect(
    leaderPage.getByTestId(TESTIDS.seatTilePressable(probeSeat)),
  ).not.toHaveAccessibleName(/队员/);
  await expect(
    observerPage.getByTestId(TESTIDS.seatTilePressable(probeSeat)),
  ).not.toHaveAccessibleName(/队员/);

  // 预选记录回声到后，顶部同步座号，昵称下不重复预选文字。
  await preselect.click();
  await expect(pickModal).toBeVisible();
  for (const seat of team) {
    await pickRow(seat).click();
  }
  await expect(pickCount).toContainText(`已选 ${team.length}/${team.length}`);
  const preselected = await awaitCommit(leaderPage, 'avalon.team.preselect', pickConfirm);
  await expect(pickModal).toBeHidden();
  for (const seat of team) {
    await expect(
      leaderPage.getByTestId(TESTIDS.seatTilePressable(seat)),
      preselected.uiMessage(`seat ${seat + 1} marked 预选`),
    ).toHaveAccessibleName(/预选/);
    await expect(observerPage.getByTestId(TESTIDS.seatTilePressable(seat))).toHaveAccessibleName(
      /预选/,
      {
        timeout: BROADCAST_SETTLE_MS,
      },
    );
    for (const page of [leaderPage, observerPage]) {
      await expect(page.getByTestId(TESTIDS.seatTile(seat))).not.toContainText('预选');
    }
    if (seat === leaderSeat) {
      for (const page of [leaderPage, observerPage]) {
        await expect(page.getByTestId(TESTIDS.seatMarker(seat, 'leader'))).toHaveText('组队者');
        await expect(page.getByTestId(TESTIDS.seatTilePressable(seat))).toHaveAccessibleName(
          /组队者/,
        );
      }
    }
  }
  if (shouldCaptureLayout) {
    const leaderMarker = leaderPage.getByTestId(TESTIDS.seatMarker(leaderSeat, 'leader'));
    const ladyMarker = leaderPage.getByTestId(ANY_LADY_MARKER);
    for (const viewport of [VIEWPORT, { width: 360, height: 800 }]) {
      await leaderPage.setViewportSize(viewport);
      await expect(leaderMarker).toHaveText('组队者');
      await expect(ladyMarker).toHaveText('湖仙');
      await leaderMarker.scrollIntoViewIfNeeded();
      await expect(leaderMarker).toBeVisible();
      await ladyMarker.scrollIntoViewIfNeeded();
      await expect(ladyMarker).toBeVisible();
      await expect(pickModal).toBeHidden();
      expect(
        await leaderPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      ).toBe(true);
      await test.info().attach(`avalon-seat-indicators-${viewport.width}`, {
        body: await leaderPage.screenshot(),
        contentType: 'image/png',
      });
    }
    await leaderPage.setViewportSize(VIEWPORT);
  }
  // 预选回声到后，组队者底部主按钮翻成「最终队伍」，非组队者页面宣告预选状态
  // （观察者的预选座号已同步，同一快照）。
  const submit = leaderPage.getByTestId(TESTIDS.avalonNominateSubmit);
  await expect(submit, preselected.uiMessage('最终队伍 enabled')).toBeEnabled();
  await expect(
    leaderPage.getByTestId(TESTIDS.actionMessage),
    preselected.uiMessage('the leader asked for the final team'),
  ).toHaveText('请确认最终队伍');
  await expect(observerPage.getByTestId(TESTIDS.actionMessage)).toHaveText('等待队长确认最终队伍');

  // 最终队伍可改选探针：modal 里换出一名非组队者队员再换回——确认前
  // 板子仍是预选阵容（换出座位仍标预选、换入座位没有徽标）；换回确认后
  // 最终队伍恢复为预选阵容，下游步骤不受影响。
  const editedOut = team.find((seat) => seat !== leaderSeat);
  if (editedOut === undefined) throw new Error('pickTeam: team has no non-leader member');
  // 弹窗隔离背景后，底层按钮不再有计算名称。核对两席的公开标签仍与开窗前完全相同。
  const originalSeat = leaderPage.getByTestId(TESTIDS.seatTilePressable(editedOut));
  const replacementSeat = leaderPage.getByTestId(TESTIDS.seatTilePressable(probeSeat));
  await expect(originalSeat).toHaveAccessibleName(/预选/);
  await expect(replacementSeat).toHaveAccessibleName(/.+/);
  await expect(replacementSeat).not.toHaveAccessibleName(/预选|队员/);
  const originalLabel = await originalSeat.getAttribute('aria-label');
  const replacementLabel = await replacementSeat.getAttribute('aria-label');
  if (!originalLabel || !replacementLabel) throw new Error('pickTeam: missing public seat label');
  await submit.click();
  await expect(pickModal).toBeVisible();
  await expect(pickCount).toContainText(`已选 ${team.length}/${team.length}`);
  await pickRow(editedOut).click();
  await expect(pickCount).toContainText(`已选 ${team.length - 1}/${team.length}`);
  await pickRow(probeSeat).click();
  await expect(pickCount).toContainText(`已选 ${team.length}/${team.length}`);
  await expect(originalSeat).toHaveAttribute('aria-label', originalLabel);
  await expect(observerPage.getByTestId(TESTIDS.seatTilePressable(editedOut))).toHaveAccessibleName(
    /预选/,
  );
  await expect(replacementSeat).toHaveAttribute('aria-label', replacementLabel);
  await expect(
    observerPage.getByTestId(TESTIDS.seatTilePressable(probeSeat)),
  ).not.toHaveAccessibleName(/预选|队员/);
  await pickRow(probeSeat).click();
  await pickRow(editedOut).click();
  await expect(pickCount).toContainText(`已选 ${team.length}/${team.length}`);
  // 最终队伍随 propose 发出，队员勾选随投票阶段回声到。
  const proposed = await awaitCommit(leaderPage, 'avalon.team.propose', pickConfirm);
  await expect(pickModal).toBeHidden();
  // 投票弹窗自动覆盖双方的座位，核对背景标签与勾选状态。
  for (const seat of team) {
    for (const page of [leaderPage, observerPage]) {
      const button = page.getByTestId(TESTIDS.seatTilePressable(seat));
      await expect(button, proposed.uiMessage(`seat ${seat + 1} marked 队员`)).toHaveAttribute(
        'aria-label',
        /队员/,
        page === observerPage ? { timeout: BROADCAST_SETTLE_MS } : {},
      );
      await expect(button).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByTestId(TESTIDS.seatTile(seat))).not.toContainText('队员');
    }
  }
}

/**
 * One ballot. The vote modal opens on the vote phase, which the leader's propose receipt
 * committed; for every other page it is a broadcast. The ballot key submits `avalon.team.vote`
 * directly (AvalonRoomScreen.tsx:416-423).
 */
async function castVote(page: Page, ballot: Ballot): Promise<CommitReceipt> {
  const modal = page.getByTestId(TESTIDS.avalonVoteModal);
  await expect(modal).toBeVisible({ timeout: BROADCAST_SETTLE_MS });
  const receipt = await awaitCommit(
    page,
    'avalon.team.vote',
    page.getByTestId(ballot === 'approve' ? TESTIDS.avalonVoteApprove : TESTIDS.avalonVoteReject),
  );
  await expect(modal, receipt.uiMessage('the ballot recorded')).toContainText('已投票');
  return receipt;
}

async function expectPublicVote(page: Page, cast: number) {
  const pending = page.getByTestId(TESTIDS.avalonHistorySummaryPendingSeats);
  const progress = page.getByTestId(TESTIDS.actionMessage);
  await expect(progress).toHaveText(
    new RegExp(`^已投\\s*${cast}\\s*/\\s*${PLAYER_COUNT}\\s*票?$`),
    {
      timeout: BROADCAST_SETTLE_MS,
    },
  );
  await expect
    .poll(async () => (await progress.ariaSnapshot()).match(/\d+/g))
    .toEqual([String(cast), String(PLAYER_COUNT)]);
  // Text and named seat images must expose the same ordered public list.
  await expect
    .poll(
      async () => {
        const summary = await pending.ariaSnapshot();
        return summary.match(/未投票|\d+号|赞成|反对/g);
      },
      { timeout: BROADCAST_SETTLE_MS },
    )
    .toEqual([
      '未投票',
      ...Array.from({ length: PLAYER_COUNT - cast }, (_, index) => `${cast + index + 1}号`),
    ]);
}

interface VoteResultExpectation {
  readonly approved: boolean;
  readonly rejectStreak?: number;
  readonly approveCount: number;
  readonly rejectCount: number;
  /** seat → ballot label for per-seat public-mode row assertions. */
  readonly rows?: ReadonlyMap<number, '赞成' | '反对'>;
}

async function expectVotePanel(page: Page, expectation: VoteResultExpectation): Promise<void> {
  const banner = expectation.approved
    ? '组队通过'
    : `组队被否决·第 ${expectation.rejectStreak ?? 1} 次`;
  await expect(page.getByTestId(TESTIDS.avalonResultBanner('vote'))).toHaveText(banner);
  await expect(page.getByTestId(TESTIDS.avalonVoteResultSummary)).toHaveText(
    `赞成 ${expectation.approveCount}反对 ${expectation.rejectCount}弃权 0`,
  );
  if (expectation.rows !== undefined) {
    for (const [seat, label] of expectation.rows) {
      await expect(page.getByTestId(TESTIDS.avalonVoteResultRow(seat))).toHaveText(
        `${seat + 1}号 ${label}`,
      );
    }
  }
}

/**
 * One quest card. The caller has asserted the quest phase on this page; the modal opens on it.
 * The card key opens 「打出成功/失败？」, whose confirm key submits `avalon.quest.play`
 * (AvalonRoomScreen.tsx:443-450).
 */
async function playQuestCard(page: Page, play: Play, role: RoleName): Promise<CommitReceipt> {
  const modal = page.getByTestId(TESTIDS.avalonQuestModal);
  await expect(modal).toBeVisible();
  if (GOOD_ROLES.has(role)) {
    // 好人只有成功牌（D17）：失败牌根本不渲染。
    await expect(page.getByTestId(TESTIDS.avalonQuestFail)).toHaveCount(0);
  }
  await page
    .getByTestId(play === 'success' ? TESTIDS.avalonQuestSuccess : TESTIDS.avalonQuestFail)
    .click();
  const receipt = await confirmPrompt(
    page,
    play === 'success' ? '打出成功？' : '打出失败？',
    'avalon.quest.play',
  );
  await expect(modal, receipt.uiMessage('the card recorded')).toContainText('已出牌');
  // 关闭 is local (onClose).
  await page.getByTestId(TESTIDS.avalonQuestClose).click();
  await expect(modal).toBeHidden();
  return receipt;
}

interface QuestResultExpectation {
  readonly round: number;
  readonly success: boolean;
  readonly successCount: number;
  readonly failCount: number;
  /** The phase after the result window (evolve.ts avalon.questResult.completed). */
  readonly nextPhase: 'nominate' | 'lady' | 'assassin';
}

async function expectQuestPanel(page: Page, expectation: QuestResultExpectation): Promise<void> {
  await expect(page.getByTestId(TESTIDS.avalonResultBanner('quest'))).toHaveText(
    `第 ${expectation.round} 轮 · ${expectation.success ? '任务成功' : '任务失败'}`,
  );
  await expect(page.getByTestId(TESTIDS.avalonQuestResultCounts)).toHaveText(
    `成功牌 ${expectation.successCount} · 失败牌 ${expectation.failCount}`,
  );
}

// ---------------------------------------------------------------------------
// One full quest round: nominate → vote → (quest) with settlement assertions
// ---------------------------------------------------------------------------

interface QuestRoundScript {
  readonly round: number;
  /** Build the team once the sitting leader is known. */
  readonly teamFor: (leaderSeat: number) => readonly number[];
  /** seat → ballot for all 10 players. */
  readonly ballots: ReadonlyMap<number, Ballot>;
  readonly voteResult: VoteResultExpectation;
  /** The one team member who plays a fail card; everyone else plays success. */
  readonly failerSeat?: number;
  readonly questResult?: QuestResultExpectation;
}

const LADY_PICK_PATTERN = /请选择要查验的玩家/;

/**
 * The caller has reached the nominate phase's sync point (the night's narration release, the
 * previous settlement's next phase on every page, or the lady holder's acknowledge receipt).
 */
async function runQuestRound(pages: Page[], roles: RoleName[], script: QuestRoundScript) {
  let team: readonly number[] = [];
  const leaderSeat = await test.step(`任务${script.round}：定位组队者并组队`, async () => {
    await expectPhase(pages[0]!, 'nominate', BROADCAST_SETTLE_MS);
    const seat = await findMarkedSeat(pages[0]!, 'leader');
    await expectPhase(pages[seat]!, 'nominate', BROADCAST_SETTLE_MS);
    await expectPhase(pages[(seat + 1) % PLAYER_COUNT]!, 'nominate', BROADCAST_SETTLE_MS);
    team = script.teamFor(seat);
    await expect(pages[seat]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
      `请选择 ${team.length} 名队员`,
    );
    // 湖仙徽标与组队者徽标同口径：只在白天五阶段显示，查看阶段不出现；
    // 进入提名、组队者出现时，湖仙徽标一起出现。
    await expect(pages[0]!.getByTestId(TESTIDS.seatMarker(seat, 'leader'))).toHaveText('组队者');
    await expect(pages[0]!.getByTestId(ANY_LADY_MARKER)).toHaveCount(1);
    await expectPhase(pages[PLAYER_COUNT - 1]!, 'nominate', BROADCAST_SETTLE_MS);
    await expect(pages[PLAYER_COUNT - 1]!.getByTestId(ANY_LADY_MARKER)).toHaveCount(1);
    await pickTeam(pages, seat, team, script.round === 1 && !script.voteResult.approved);
    return seat;
  });

  await test.step(`任务${script.round}：全员公投`, async () => {
    const leaderPage = pages[leaderSeat]!;
    const leaderModal = leaderPage.getByTestId(TESTIDS.avalonVoteModal);
    await expect(leaderModal).toBeVisible();
    for (const seat of team) {
      await expect(leaderPage.getByTestId(TESTIDS.avalonVoteTeam(seat))).toBeVisible();
    }
    // 提交以草稿为准：第二名玩家页面的投票队伍名单与草稿逐一一致。
    const observerPage = pages[(leaderSeat + 1) % PLAYER_COUNT]!;
    await expect(observerPage.getByTestId(TESTIDS.avalonVoteModal)).toBeVisible({
      timeout: BROADCAST_SETTLE_MS,
    });
    for (const seat of team) {
      await expect(observerPage.getByTestId(TESTIDS.avalonVoteTeam(seat))).toBeVisible();
    }
    for (let seat = 0; seat < pages.length; seat += 1) {
      const receipt = await castVote(pages[seat]!, script.ballots.get(seat)!);
      if (seat === 0) {
        const voter = pages[0]!;
        const modal = voter.getByTestId(TESTIDS.avalonVoteModal);
        const approved = script.ballots.get(0) === 'approve';
        await expect(modal, receipt.uiMessage('private ballot')).toContainText(
          `已投票（${approved ? '赞成' : '反对'}）`,
        );
        await expect(modal).not.toContainText('未投票');
        for (const [id, selected] of [
          [TESTIDS.avalonVoteApprove, approved],
          [TESTIDS.avalonVoteReject, !approved],
        ] as const) {
          const choice = modal.getByTestId(id);
          await expect(choice).toHaveAttribute('aria-pressed', String(selected));
          if (!selected) await expect(choice).toBeEnabled();
        }
        const background = voter.getByTestId(TESTIDS.avalonHistorySummaryPendingSeats);
        await expect(background).toBeAttached();
        await expect.poll(() => background.ariaSnapshot()).toBe('');
        await modal.getByTestId(TESTIDS.avalonVoteClose).click();
        await expect(modal).toBeHidden();
        await expectPublicVote(voter, 1);
      } else if (seat === 1) {
        await expectPublicVote(pages[0]!, 2);
      }
    }
  });

  await test.step(`任务${script.round}：展示投票结果后自动推进`, async () => {
    // The last ballot (seat PLAYER_COUNT - 1) armed the collect countdown.
    await expectSettlement(
      pages,
      pages[PLAYER_COUNT - 1]!,
      'vote',
      (page) => expectVotePanel(page, script.voteResult),
      script.voteResult.approved ? 'quest' : 'nominate',
    );
  });

  if (script.questResult !== undefined) {
    const questResult = script.questResult;
    await test.step(`任务${script.round}：队员出牌`, async () => {
      for (const seat of team) {
        const play: Play = seat === script.failerSeat ? 'fail' : 'success';
        await playQuestCard(pages[seat]!, play, roles[seat]!);
      }
    });
    await test.step(`任务${script.round}：展示任务结果后自动推进`, async () => {
      // The last card (the team's last seat) armed the collect countdown.
      await expectSettlement(
        pages,
        pages[team[team.length - 1]!]!,
        'quest',
        (page) => expectQuestPanel(page, questResult),
        questResult.nextPhase,
      );
    });
  }
  return leaderSeat;
}

function allBallots(ballot: Ballot, overrides?: ReadonlyMap<number, Ballot>): Map<number, Ballot> {
  const ballots = new Map<number, Ballot>();
  for (let seat = 0; seat < PLAYER_COUNT; seat += 1) ballots.set(seat, ballot);
  if (overrides !== undefined) for (const [seat, value] of overrides) ballots.set(seat, value);
  return ballots;
}

/** leader + fillers, de-duplicated, truncated to size. */
function buildTeam(leaderSeat: number, size: number, fillers: readonly number[]): number[] {
  const team: number[] = [];
  for (const seat of [leaderSeat, ...fillers]) {
    if (!team.includes(seat)) team.push(seat);
    if (team.length === size) break;
  }
  if (team.length !== size) throw new Error(`buildTeam: cannot fill ${size} seats`);
  return team;
}

// ---------------------------------------------------------------------------
// Lady of the Lake
// ---------------------------------------------------------------------------

interface LadyCheckResult {
  readonly holderSeat: number;
  readonly targetSeat: number;
}

/**
 * The caller's settlement asserted the lady phase on every page. The seat tap opens 「查验N号？」,
 * whose confirm key submits `avalon.lady.check` (AvalonRoomScreen.tsx:192-205); the result
 * modal's close key submits `avalon.lady.acknowledge` (AvalonRoomScreen.tsx:462-472).
 */
async function runLadyCheck(
  pages: Page[],
  chooseTarget: (holderSeat: number) => number,
  expectedFactionLabel: '是好人' | '是坏人',
  expectedHolderSeat?: number,
): Promise<LadyCheckResult> {
  const holderSeat = await findMarkedSeat(pages[0]!, 'lady');
  if (expectedHolderSeat !== undefined) expect(holderSeat).toBe(expectedHolderSeat);
  const holderPage = pages[holderSeat]!;
  await expect(holderPage.getByTestId(TESTIDS.actionMessage)).toContainText(LADY_PICK_PATTERN);
  const targetSeat = chooseTarget(holderSeat);
  const targetPage = pages[targetSeat]!;
  // PR-B (lady bystanders): everyone else watches the public process
  // in their bottom panel — first the picking, then who was picked.
  const bystanderSeat = pages.findIndex((_, seat) => seat !== holderSeat && seat !== targetSeat);
  const bystanderPage = pages[bystanderSeat]!;
  await expect(bystanderPage.getByTestId(TESTIDS.actionMessage)).toHaveText(
    new RegExp(`^${holderSeat + 1} 号 · .+ 正在查验$`),
  );

  await new RoomPage(holderPage).getSeatTile(targetSeat).click();
  const checked = await confirmPrompt(holderPage, `查验${targetSeat + 1}号？`, 'avalon.lady.check');
  await expect(bystanderPage.getByTestId(TESTIDS.actionMessage)).toHaveText(
    new RegExp(
      `^${holderSeat + 1} 号 · .+ 已选择查验 ${targetSeat + 1} 号 · .+，等待持有人确认结果$`,
    ),
    { timeout: BROADCAST_SETTLE_MS },
  );

  // 持有人确认结果前，湖仙尚未转交；被查验者看不到结果（旁观者页已同步到查验后的快照）。
  await expect(bystanderPage.getByTestId(TESTIDS.seatMarker(holderSeat, 'lady'))).toBeVisible();
  await expect(bystanderPage.getByTestId(TESTIDS.seatMarker(targetSeat, 'lady'))).toHaveCount(0);
  await expect(targetPage.getByTestId(TESTIDS.avalonLadyResultModal)).toHaveCount(0);

  const resultModal = holderPage.getByTestId(TESTIDS.avalonLadyResultModal);
  await expect(resultModal, checked.uiMessage('the lady result shown')).toBeVisible();
  await expect(holderPage.getByTestId(TESTIDS.avalonLadyResultText)).toHaveText(
    new RegExp(`^${targetSeat + 1} 号 · .+ ${expectedFactionLabel}。$`),
  );
  const acknowledged = await awaitCommit(
    holderPage,
    'avalon.lady.acknowledge',
    holderPage.getByTestId(TESTIDS.avalonLadyResultClose),
  );
  await expect(resultModal, acknowledged.uiMessage('the lady result closed')).toBeHidden();
  await expect(bystanderPage.getByTestId(TESTIDS.seatMarker(targetSeat, 'lady'))).toBeVisible({
    timeout: BROADCAST_SETTLE_MS,
  });
  await expect(bystanderPage.getByTestId(TESTIDS.seatMarker(holderSeat, 'lady'))).toHaveCount(0);
  return { holderSeat, targetSeat };
}

// ---------------------------------------------------------------------------
// Main flow
// ---------------------------------------------------------------------------

test.describe('Avalon full game', () => {
  test('10 名真人一局：夜晚、否决轮转、四轮任务、两次湖仙、保护轮、刺杀翻盘', async ({
    browser,
  }, testInfo) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
    const { pages } = fixture;
    const rooms = pages.map((page) => new RoomPage(page));
    const hostPage = pages[0];

    try {
      for (const page of pages) await page.setViewportSize(VIEWPORT);

      await test.step('房主建房并配置 10 人局（公投）', async () => {
        await new HomePage(hostPage).clickCreateRoom('avalon');
        await expect(hostPage.getByTestId(TESTIDS.gameConfigScreenRoot('avalon'))).toBeVisible({
          timeout: ROUTE_CHUNK_LOAD_MS,
        });
        const count = hostPage.getByTestId(TESTIDS.gameConfigField('avalon', 'numberOfPlayers'));
        await expect(count).toHaveValue('6');
        const increment = hostPage.getByTestId(
          TESTIDS.gameConfigFieldIncrement('avalon', 'numberOfPlayers'),
        );
        await expect(increment).toHaveAccessibleName('增加人数');
        for (let expected = 7; expected <= 10; expected += 1) {
          await increment.click();
          await expect(count).toHaveValue(String(expected));
        }
        await hostPage
          .getByTestId(TESTIDS.gameConfigFieldOption('avalon', 'voteMode', 'public'))
          .click();
        const configRoot = hostPage.getByTestId(TESTIDS.gameConfigScreenRoot('avalon'));
        await expect(configRoot).toContainText('公投：投票结算后同时亮票');
        await expect(configRoot).toContainText('本局板子（10 人）');
        await expect(configRoot).toContainText('第1轮3人第2轮4人第3轮4人第4轮5人需2败第5轮5人');
        await expect(configRoot).toContainText('私下只看阵营，不看角色');
        await hostPage.getByTestId(TESTIDS.gameConfigSubmit('avalon')).click();
        await rooms[0]!.waitForReady('created');
      });

      await test.step('10 名真人入房入座', async () => {
        const code = await rooms[0]!.getRoomCode();
        await rooms[0]!.seatAt(0);
        for (let seat = 1; seat < PLAYER_COUNT; seat += 1) {
          await rooms[seat]!.joinViaCode(code);
          await rooms[seat]!.seatAt(seat);
        }
        // The last seat is another page's receipt.
        await rooms[0]!.expectRoomAction(
          TESTIDS.assignRolesButton,
          '分配角色',
          BROADCAST_SETTLE_MS,
        );
      });
      await hostPage.screenshot({ path: testInfo.outputPath('avalon-lobby.png') });

      const roles = await test.step('发牌、全员查看身份并捕获各自角色', async () => {
        await rooms[0]!.prepareRoles();
        await rooms[0]!.expectHostTaskBlockedReason(
          TESTIDS.startGameButton,
          /^\d+\/10 位玩家已查看身份，等待剩余玩家$/,
        );
        const captured: RoleName[] = [];
        // 湖仙徽标只在白天五阶段显示（与组队者徽标同口径），查看阶段不出现。
        await expect(hostPage.getByTestId(ANY_LADY_MARKER)).toHaveCount(0);
        for (const room of rooms) captured.push(await viewAndCaptureRole(room));
        // The last page's own role-view receipt has synced its viewing state.
        await expect(pages[PLAYER_COUNT - 1]!.getByTestId(ANY_LADY_MARKER)).toHaveCount(0);
        await rooms[0]!.expectRoomAction(TESTIDS.startGameButton, '开始游戏', BROADCAST_SETTLE_MS);
        return captured;
      });

      // 引擎固定板 AVALON_BOARDS[10]：6 好 4 坏（忠臣×4、无爪牙）。
      const countRole = (name: RoleName) => roles.filter((role) => role === name).length;
      expect(countRole('梅林')).toBe(1);
      expect(countRole('派西维尔')).toBe(1);
      expect(countRole('忠臣')).toBe(4);
      expect(countRole('莫甘娜')).toBe(1);
      expect(countRole('刺客')).toBe(1);
      expect(countRole('莫德雷德')).toBe(1);
      expect(countRole('奥伯伦')).toBe(1);
      expect(countRole('爪牙')).toBe(0);

      const seatOf = (name: RoleName) => roles.indexOf(name);
      const merlinSeat = seatOf('梅林');
      const percivalSeat = seatOf('派西维尔');
      const morganaSeat = seatOf('莫甘娜');
      const assassinSeat = seatOf('刺客');
      const mordredSeat = seatOf('莫德雷德');
      const oberonSeat = seatOf('奥伯伦');
      const evilSeats = roles
        .map((role, seat) => (EVIL_ROLES.has(role) ? seat : -1))
        .filter((seat) => seat >= 0);
      const goodSeats = roles
        .map((role, seat) => (GOOD_ROLES.has(role) ? seat : -1))
        .filter((seat) => seat >= 0);
      expect(evilSeats).toHaveLength(4);
      expect(goodSeats).toHaveLength(6);

      await test.step('房主开始游戏，进入夜晚坏人互认', async () => {
        // 开始游戏 queues the night-start narration (engine.ts beginGame).
        const since = await markBeforeNarration(hostPage);
        const begun = await rooms[0]!.startGame();
        // 夜晚状态条是进度形态：1 / 3 步 · 坏人互认。
        const progress = hostPage.getByTestId(TESTIDS.roomProgressIndicator);
        await expect(progress, begun.uiMessage('the night progress')).toContainText('1 / 3 步');
        await expect(progress).toContainText('坏人互认');
        await awaitNarrationReleased(hostPage, since);
      });

      await test.step('夜晚：奥伯伦全程闭眼（无确认入口、看不见任何同伴）', async () => {
        // 引擎参与者表（getAvalonNightParticipants）与可见性裁剪都把奥伯伦
        // 排除在互认外：他夜里没有确认按钮、没有弹窗，只能等待——这正是
        // 规则口径（不参与、不确认）。「别人也看不见他」由下一拍三人互认的
        // 同伴集合断言（不含奥伯伦）覆盖。
        // PR-B G-5: a non-participant's bottom panel names what they
        // are waiting for instead of going blank (shown once narration is released).
        await expect(pages[oberonSeat]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
          '等待本步玩家确认',
          { timeout: BROADCAST_SETTLE_MS },
        );
        await expect(pages[oberonSeat]!.getByTestId(NIGHT_INFO_BUTTON)).toHaveCount(0);
      });

      await test.step('夜晚：其余坏人互认同伴（不含奥伯伦）', async () => {
        await confirmNightInfo(pages[morganaSeat]!, '坏人互认', [assassinSeat, mordredSeat]);
        await confirmNightInfo(pages[assassinSeat]!, '坏人互认', [morganaSeat, mordredSeat]);
        await confirmLastNightInfo(hostPage, pages[mordredSeat]!, '坏人互认', [
          morganaSeat,
          assassinSeat,
        ]);
        // PR-B G-5: once step 1 settles, its confirmed participants
        // and the never-participating loyal seat both wait on step 2.
        const loyalSeat = goodSeats.find((seat) => seat !== merlinSeat && seat !== percivalSeat)!;
        await expect(pages[morganaSeat]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
          '等待本步玩家确认',
          { timeout: BROADCAST_SETTLE_MS },
        );
        await expect(pages[loyalSeat]!.getByTestId(TESTIDS.actionMessage)).toHaveText(
          '等待本步玩家确认',
          { timeout: BROADCAST_SETTLE_MS },
        );
        // 忠臣全程没有夜晚确认入口。
        await expect(pages[loyalSeat]!.getByTestId(NIGHT_INFO_BUTTON)).toHaveCount(0);
      });

      await test.step('夜晚：梅林看见除莫德雷德外的全部坏人', async () => {
        await confirmLastNightInfo(hostPage, pages[merlinSeat]!, '梅林的视野', [
          morganaSeat,
          assassinSeat,
          oberonSeat,
        ]);
      });

      await test.step('夜晚：派西维尔看见梅林与莫甘娜（不辨真假）', async () => {
        // The last step: its settlement ends the night (evolve.ts avalon.night.step) and queues
        // the closing narration.
        await confirmLastNightInfo(hostPage, pages[percivalSeat]!, '派西维尔的视野', [
          merlinSeat,
          morganaSeat,
        ]);
      });

      // ---------------- 任务一：首提案否决、次提案通过、全成功 ----------------
      const leader1 = await runQuestRound(pages, roles, {
        round: 1,
        teamFor: () => [0, 1, 2],
        ballots: allBallots('reject'),
        voteResult: {
          approved: false,
          rejectStreak: 1,
          approveCount: 0,
          rejectCount: 10,
          rows: new Map([[0, '反对']]),
        },
      });

      const leader2 = await runQuestRound(pages, roles, {
        round: 1,
        teamFor: (leaderSeat) => buildTeam(leaderSeat, 3, goodSeats),
        ballots: allBallots(
          'approve',
          new Map<number, Ballot>([
            [evilSeats[0]!, 'reject'],
            [evilSeats[1]!, 'reject'],
          ]),
        ),
        voteResult: {
          approved: true,
          approveCount: 8,
          rejectCount: 2,
          // 赞成行选一名确定投了赞成的座位（两名指定反对者之外任意一人；
          // 不能选新组队者——他可能恰好就是指定反对者之一）。
          rows: new Map<number, '赞成' | '反对'>([
            [evilSeats[0]!, '反对'],
            [evilSeats[1]!, '反对'],
            [
              Array.from({ length: PLAYER_COUNT }, (_, seat) => seat).find(
                (seat) => seat !== evilSeats[0] && seat !== evilSeats[1],
              )!,
              '赞成',
            ],
          ]),
        },
        questResult: {
          round: 1,
          success: true,
          successCount: 3,
          failCount: 0,
          nextPhase: 'nominate',
        },
      });
      // 否决后组队者顺延一位（轮转断言）。
      expect(leader2).toBe((leader1 + 1) % PLAYER_COUNT);
      // The settlement asserted the next phase on every page; the summary is that snapshot.
      await expect(hostPage.getByTestId(TESTIDS.avalonHistorySummary)).toContainText(
        '任务一 · 成功（成功牌 3）',
      );

      // ---------------- 任务二：一票失败 → 任务失败，其后湖仙一 ----------------
      const failer2 = evilSeats[0]!;
      await runQuestRound(pages, roles, {
        round: 2,
        teamFor: (leaderSeat) => buildTeam(leaderSeat, 4, [failer2, ...goodSeats]),
        ballots: allBallots('approve'),
        voteResult: { approved: true, approveCount: 10, rejectCount: 0 },
        failerSeat: failer2,
        questResult: { round: 2, success: false, successCount: 3, failCount: 1, nextPhase: 'lady' },
      });
      const lady1 = await test.step('湖中仙女查验一：查中坏人、令牌转移', async () =>
        runLadyCheck(
          pages,
          (holderSeat) => evilSeats.find((seat) => seat !== holderSeat)!,
          '是坏人',
        ));
      await expect(hostPage.getByTestId(TESTIDS.avalonHistorySummary)).toContainText(
        '任务二 · 失败（失败牌 1）',
      );

      await test.step('对局记录：按任务分 tab 回看已结算轮次', async () => {
        // The match record is the round's record: a standing key of the action zone (用户 2026-12-05).
        const hostRoom = rooms[0]!;
        await hostRoom.expectZoneAction(TESTIDS.avalonHistoryButton, '对局记录');
        await hostRoom.actionZone.getByTestId(TESTIDS.avalonHistoryButton).click();
        await expect(hostPage.getByTestId(TESTIDS.avalonHistoryTab(1))).toBeVisible();
        await hostPage.getByTestId(TESTIDS.avalonHistoryTab(1)).click();
        const round1Banner = hostPage.getByTestId(TESTIDS.avalonHistoryRoundBanner(1));
        await expect(round1Banner).toContainText('任务一 · 成功');
        await expect(round1Banner).toContainText('3 张成功牌，0 张失败牌');
        await hostPage.getByTestId(TESTIDS.avalonHistoryTab(2)).click();
        const round2Banner = hostPage.getByTestId(TESTIDS.avalonHistoryRoundBanner(2));
        await expect(round2Banner).toContainText('任务二 · 失败');
        await expect(round2Banner).toContainText('3 张成功牌，1 张失败牌');
        await hostPage
          .getByTestId(TESTIDS.avalonHistoryOverlay)
          .getByTestId(TESTIDS.roomDialogCloseButton)
          .click();
      });

      // ---------------- 任务三：全成功（第二胜），其后湖仙二 ----------------
      await runQuestRound(pages, roles, {
        round: 3,
        teamFor: (leaderSeat) => buildTeam(leaderSeat, 4, goodSeats),
        ballots: allBallots('approve'),
        voteResult: { approved: true, approveCount: 10, rejectCount: 0 },
        questResult: { round: 3, success: true, successCount: 4, failCount: 0, nextPhase: 'lady' },
      });

      // 令牌转移：第二次的持有人必须就是第一次的被查验者（runLadyCheck 内先断言再动手）。
      await test.step('湖中仙女查验二：新持有人查中好人', async () =>
        runLadyCheck(
          pages,
          (holderSeat) =>
            goodSeats.find(
              (seat) =>
                seat !== holderSeat && seat !== lady1.holderSeat && seat !== lady1.targetSeat,
            )!,
          '是好人',
          lady1.targetSeat,
        ));

      // ---------------- 任务四：保护轮，一票失败仍判成功（第三胜） ----------------
      const failer4 = evilSeats[0]!;
      await runQuestRound(pages, roles, {
        round: 4,
        teamFor: (leaderSeat) => buildTeam(leaderSeat, 5, [failer4, ...goodSeats]),
        ballots: allBallots('approve'),
        voteResult: { approved: true, approveCount: 10, rejectCount: 0 },
        failerSeat: failer4,
        questResult: {
          round: 4,
          success: true,
          successCount: 4,
          failCount: 1,
          nextPhase: 'assassin',
        },
      });

      // ---------------- 刺杀：指认真梅林，坏人翻盘 ----------------
      // The settlement asserted the assassin phase on every page.
      const accused = await test.step('刺杀：刺客指认真梅林', async () => {
        const assassinPage = pages[assassinSeat]!;
        await expect(assassinPage.getByTestId(TESTIDS.actionMessage)).toContainText(
          '请选择要指认为梅林的玩家',
        );
        const otherEvilSeat = evilSeats.find(
          (seat) => seat !== assassinSeat && seat !== oberonSeat,
        )!;
        await expect(pages[otherEvilSeat]!.getByTestId(TESTIDS.actionMessage)).toContainText(
          '坏人商量时间',
        );
        await expect(pages[goodSeats[0]!]!.getByTestId(TESTIDS.actionMessage)).toContainText(
          '坏人正在商量刺杀目标',
        );
        await new RoomPage(assassinPage).getSeatTile(merlinSeat).click();
        // AvalonRoomScreen.tsx:172-190.
        return await confirmPrompt(
          assassinPage,
          `指认${merlinSeat + 1}号为梅林？`,
          'avalon.assassin.accuse',
        );
      });

      await test.step('终局：坏人获胜、全员身份公开、对局记录收束', async () => {
        // 终局结算只在本局复盘里：座位表上方不再有常驻结算区，复盘由
        // 平台统一的复盘对话框呈现；非房主玩家从共享操作入口打开，
        // 房主走行动区里的复盘入口。The assassin's page has its own receipt; the host's
        // ended state is a broadcast of it.
        await new RoomPage(pages[assassinSeat]!).expectPhase('ended', accused);
        for (const page of [hostPage, pages[assassinSeat]!]) {
          const reviewKey =
            page === hostPage
              ? await rooms[0]!.roomAction(TESTIDS.roomReviewOpenButton, BROADCAST_SETTLE_MS)
              : await rooms[assassinSeat]!.roomAction(TESTIDS.roomReviewOpenButton);
          await reviewKey.click();
          const review = page.getByTestId(TESTIDS.roomReviewDialog);
          await expect(review).toBeVisible();
          await expect(review).toContainText('坏人获胜');
          await expect(review).toContainText(
            `刺杀结局${assassinSeat + 1} 刺客命中${merlinSeat + 1} 梅林`,
          );
          const closeReview = page.getByTestId(TESTIDS.roomDialogCloseButton);
          await expect(closeReview).toHaveAccessibleName('关闭详情');
          await closeReview.click();
          await expect(review).toBeHidden();
        }
        // 房主再次打开复盘，同样走行动区。
        await rooms[0]!.clickRoomAction(TESTIDS.roomReviewOpenButton);
        const hostReview = hostPage.getByTestId(TESTIDS.roomReviewDialog);
        await expect(hostReview).toBeVisible();
        // 全员身份：身份墙每座一行，写出该座角色与阵营。
        for (let seat = 0; seat < PLAYER_COUNT; seat += 1) {
          const row = hostReview.getByTestId(TESTIDS.roomReviewRosterRow(seat));
          await expect(row).toContainText(roles[seat]!);
          await expect(row).toContainText(EVIL_ROLES.has(roles[seat]!) ? '坏人' : '好人');
        }
        // 复盘湖仙节必带查验结果（湖仙一查中坏人）；对局记录则不带结果。
        const transfer = hostReview.getByTestId(
          TESTIDS.roomReviewTransfer(lady1.holderSeat, lady1.targetSeat),
        );
        await expect(transfer).toContainText('坏人阵营');
        await expect(transfer).not.toContainText('查验结果仅当时的持有人可见');
        await hostPage.getByTestId(TESTIDS.roomDialogCloseButton).click();
        await expect(hostReview).toBeHidden();
        await expect(hostPage.getByTestId(TESTIDS.avalonHistorySummary)).toContainText('坏人获胜');
        // PR-B G-6: the ended wait lives only in the bottom panel of
        // seated non-host players (shared constant, no full stop);
        // the settlement section no longer repeats it for anyone and
        // the host is never told to wait on themselves.
        await expect(pages[1]!.getByTestId(TESTIDS.actionMessage)).toHaveText('等待房主操作', {
          timeout: BROADCAST_SETTLE_MS,
        });
        await expect(pages[1]!.getByTestId(TESTIDS.roomScreenRoot)).not.toContainText(
          '等待房主操作（再来一局 / 返回大厅）。',
        );
        await expect(hostPage.getByTestId(TESTIDS.roomScreenRoot)).not.toContainText(
          '等待房主操作（再来一局 / 返回大厅）',
        );
        await hostPage.screenshot({ path: testInfo.outputPath('avalon-ended.png') });
      });
    } finally {
      await closeAll(fixture);
    }
  });
});
