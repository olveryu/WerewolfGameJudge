import { SECRETHITLER_NIGHT_VIEW_ACTION_KEY } from '@game-judge/game-engine/games/secrethitler/public';
import type { Page } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, createPlayerContexts, expect, test } from '../fixtures/app.fixture';
import {
  BROADCAST_SETTLE_MS,
  ROUTE_CHUNK_LOAD_MS,
  TIMED_ADVANCE_MS,
  UI_SETTLE_MS,
} from '../helpers/budgets';
import {
  awaitCommit,
  awaitNarrationReleased,
  markBeforeNarration,
} from '../helpers/command-frames';
import { pressPromptButton, readPromptText } from '../helpers/prompts';
import { anySeatTestId } from '../helpers/ui';
import { HomePage } from '../pages/HomePage';
import { SecrethitlerRoomPage } from '../pages/SecrethitlerRoomPage';

const PLAYER_COUNT = 10;
const VIEWPORT = { width: 1280, height: 900 };
/** The public result's chaos summary line (SecrethitlerRoomScreen.tsx SecrethitlerPublicResult). */
const CHAOS_RESULT_PATTERN = /^混乱：自动施行(自由派|法西斯)政策$/;

/** The Secret Hitler room page of one player, with that player's browser page for direct reads. */
class PlayerRoom extends SecrethitlerRoomPage {
  get view(): Page {
    return this.page;
  }
}

type RoleName = '自由派' | '法西斯' | '希特勒';
type Phase =
  | 'election'
  | 'legislativePresident'
  | 'legislativeChancellor'
  | 'executive'
  | 'vetoResponse'
  | 'ended';

async function viewAndCaptureRole(room: PlayerRoom): Promise<RoleName> {
  const displayName = await room.viewRoleAndCapture();
  if (displayName === '自由派' || displayName === '法西斯' || displayName === '希特勒') {
    return displayName;
  }
  throw new Error(`Secret Hitler role card shows an unknown role: ${displayName}`);
}

function parseSeatNumbers(message: string): number[] {
  const seats = new Set<number>();
  for (const match of message.matchAll(/(\d+)号/g)) seats.add(Number(match[1]) - 1);
  return [...seats].sort((a, b) => a - b);
}

/**
 * The first-night recognition of one participant. The caller has awaited the host's release of
 * the night-start narration, so the step key reaches this page as a broadcast.
 */
async function confirmNightInfo(page: Page, expectedSeats: readonly number[]): Promise<void> {
  const infoButton = page.getByTestId(
    TESTIDS.stepInteractionButton(SECRETHITLER_NIGHT_VIEW_ACTION_KEY),
  );
  await expect(infoButton).toBeEnabled({ timeout: BROADCAST_SETTLE_MS });
  await infoButton.click();
  // 查看 opens the card locally (useStepInteraction.ts: "Showing the view sends nothing").
  await pressPromptButton(page, {
    title: '查看夜间信息？',
    buttonIndex: 1,
    buttonLabel: '查看',
    command: null,
  });
  const info = await readPromptText(page, '坏人互认');
  const message = info.slice(info.indexOf('\n') + 1);
  expect(parseSeatNumbers(message)).toEqual([...expectedSeats].sort((a, b) => a - b));
  await pressPromptButton(page, {
    title: '坏人互认',
    buttonIndex: 0,
    buttonLabel: '知道了',
    command: 'secrethitler.step.submit',
  });
}

/**
 * The seat carrying `marker` on `page`. The caller has synced `page` to the phase whose snapshot
 * placed the marker, so the markers are read from the rendered board (default timeout).
 */
async function findSeatWithMarker(
  page: Page,
  seatCount: number,
  marker: 'president' | 'chancellor',
): Promise<number> {
  let markerSeat: number | null = null;
  await expect
    .poll(
      async () => {
        markerSeat = null;
        for (let seat = 0; seat < seatCount; seat += 1) {
          if ((await page.getByTestId(TESTIDS.seatMarker(seat, marker)).count()) > 0) {
            markerSeat = seat;
            break;
          }
        }
        return markerSeat;
      },
      { message: `Expected a Secret Hitler ${marker} seat marker` },
    )
    .not.toBeNull();
  if (markerSeat === null) throw new Error(`Missing Secret Hitler ${marker} seat marker`);
  return markerSeat;
}

/**
 * After the public result's window: every page reaches `nextPhase` (the countdown runs out on the
 * server). `windowPage` asserted the window's content; every other page asserts the outcome on its
 * board's latest result. The caller has synced `windowPage` to `publicResult`.
 */
async function expectResultSettled(
  rooms: readonly PlayerRoom[],
  windowPage: number,
  nextPhase: Phase,
  latestResult: string | null,
): Promise<void> {
  await Promise.all(
    rooms.map(async (room, index) => {
      await room.expectPhase(nextPhase, TIMED_ADVANCE_MS);
      if (index === windowPage || latestResult === null) return;
      await expect(room.view.getByTestId(TESTIDS.secrethitlerLatestResult)).toHaveText(
        `最近结果 · ${latestResult}`,
      );
    }),
  );
}

/**
 * Every living seat votes; the host's page waits for the public result and asserts the window,
 * every other page the next phase and the board's latest result.
 */
async function voteAll(
  rooms: readonly PlayerRoom[],
  eliminatedSeats: ReadonlySet<number>,
  votes: readonly ('ja' | 'nein')[],
  opts: {
    readonly voteMode: 'public' | 'secret';
    readonly nextPhase: Phase;
    readonly changeFirstVote?: boolean;
    readonly chaos?: boolean;
  },
): Promise<void> {
  expect(votes).toHaveLength(rooms.length);
  const livingVotes = votes.filter((_, seat) => !eliminatedSeats.has(seat));
  const yesCount = livingVotes.filter((vote) => vote === 'ja').length;
  const noCount = livingVotes.length - yesCount;
  const passed = yesCount > noCount;
  // The voting sheet opens on every page from the president's nomination (another page's receipt).
  await Promise.all(
    rooms.map(async (room, seat) => {
      if (eliminatedSeats.has(seat)) return;
      await expect(room.view.getByTestId(TESTIDS.secrethitlerActionModal)).toHaveAttribute(
        'role',
        'dialog',
        { timeout: BROADCAST_SETTLE_MS },
      );
    }),
  );
  if (opts.changeFirstVote === true) {
    const first = rooms[0]!;
    const initialVote =
      votes[0] === 'ja' ? TESTIDS.secrethitlerVoteNo : TESTIDS.secrethitlerVoteYes;
    const initial = await awaitCommit(
      first.view,
      'secrethitler.government.castVote',
      first.view.getByTestId(initialVote),
    );
    await expect(
      first.view.getByTestId(TESTIDS.secrethitlerActionModal),
      initial.uiMessage('the voting sheet closed'),
    ).toBeHidden();
    await first.openGameAction('修改选票');
    await expect(first.view.getByTestId(TESTIDS.secrethitlerActionModal)).toBeVisible();
  }
  await Promise.all(
    rooms.map(async (room, seat) => {
      if (eliminatedSeats.has(seat)) return;
      const voteTestId =
        votes[seat] === 'ja' ? TESTIDS.secrethitlerVoteYes : TESTIDS.secrethitlerVoteNo;
      const cast = await awaitCommit(
        room.view,
        'secrethitler.government.castVote',
        room.view.getByTestId(voteTestId),
      );
      await expect(
        room.view.getByTestId(TESTIDS.secrethitlerActionModal),
        cast.uiMessage('the voting sheet closed'),
      ).toBeHidden();
    }),
  );

  const host = rooms[0]!;
  // The last vote armed the settle countdown; the server opens the public result when it ends.
  await host.expectPhase('publicResult', TIMED_ADVANCE_MS);
  await expect(host.view.getByTestId(TESTIDS.secrethitlerSettledVoteBanner)).toBeVisible();
  await expect(host.view.getByTestId(TESTIDS.secrethitlerVoteResultSummary)).toHaveText(
    `政府${passed ? '通过' : '未通过'}：赞成 ${yesCount}，反对 ${noCount}`,
  );
  if (opts.voteMode === 'secret') {
    // The summary above proves the window rendered; a secret vote lists no ballots in it.
    await expect(
      host.view.getByTestId(anySeatTestId(TESTIDS.secrethitlerVoteResultRow)),
    ).toHaveCount(0);
  } else {
    for (const [seat, vote] of votes.entries()) {
      const resultRow = host.view.getByTestId(TESTIDS.secrethitlerVoteResultRow(seat));
      if (eliminatedSeats.has(seat)) {
        await expect(resultRow).toHaveCount(0);
      } else {
        await expect(resultRow).toContainText(vote === 'ja' ? '赞成' : '反对');
      }
    }
  }
  // The chaos policy is the deck's top card, so the window names which one was enacted.
  let chaosPolicy: string | null = null;
  if (opts.chaos === true) {
    await expect(host.view.getByTestId(TESTIDS.secrethitlerPolicyResultImage)).toBeVisible();
    const chaosSummary = host.view.getByTestId(TESTIDS.secrethitlerChaosResultSummary);
    await expect(chaosSummary).toHaveText(CHAOS_RESULT_PATTERN);
    const chaos = CHAOS_RESULT_PATTERN.exec(await chaosSummary.innerText());
    if (chaos === null) throw new Error('Secret Hitler chaos result names no policy');
    chaosPolicy = chaos[1]!;
  }
  const latestResult =
    opts.nextPhase === 'ended'
      ? null
      : chaosPolicy !== null
        ? `混乱自动施行${chaosPolicy}政策`
        : `政府${passed ? '通过' : '未通过'}`;
  await expectResultSettled(rooms, 0, opts.nextPhase, latestResult);
}

/**
 * The legislative session of a passed government. Every page stands in `legislativePresident`
 * (voteAll synced it). Returns the enacted policy, or null after a vetoed agenda.
 */
async function legislate(
  rooms: readonly PlayerRoom[],
  presidentSeat: number,
  requestVeto: boolean,
): Promise<{ policy: 'liberal' | 'fascist'; chancellorSeat: number } | null> {
  const president = rooms[presidentSeat]!;
  await president.discardPolicy();
  // discardPolicy awaited the presidentDiscard receipt; the server moved on in that commit.
  await president.expectPhase('legislativeChancellor', UI_SETTLE_MS);
  const chancellorSeat = await findSeatWithMarker(president.view, rooms.length, 'chancellor');
  const chancellor = rooms[chancellorSeat]!;
  await chancellor.expectPhase('legislativeChancellor', BROADCAST_SETTLE_MS);
  const enacted = await chancellor.enactOrRequestVeto(requestVeto);
  if (enacted.kind === 'veto') {
    // The veto request moves straight to the president's answer (gameplay.ts decideChancellorResolve).
    await chancellor.expectPhase('vetoResponse', UI_SETTLE_MS);
    await president.expectPhase('vetoResponse', BROADCAST_SETTLE_MS);
    await president.openGameAction('回应否决');
    await president.view.getByTestId(TESTIDS.secrethitlerVetoApprove).click();
    const vetoed = await pressPromptButton(president.view, {
      title: '同意否决？',
      buttonIndex: 1,
      buttonLabel: '确定',
      command: 'secrethitler.policy.vetoRespond',
    });
    // The vetoRespond commit opened the public result (gameplay.ts decideVetoRespond).
    await president.expectPhase('publicResult', vetoed);
    await expect(
      president.view.getByTestId(TESTIDS.secrethitlerPublicResultDialog),
      vetoed.uiMessage('the veto result shown'),
    ).toContainText('总统同意否决');
    await expectResultSettled(rooms, presidentSeat, 'election', '总统同意否决');
    return null;
  }
  // enactOrRequestVeto awaited the chancellorResolve receipt, which opened the public result.
  await chancellor.expectPhase('publicResult', UI_SETTLE_MS);
  await expect(chancellor.view.getByTestId(TESTIDS.secrethitlerPolicyResultImage)).toBeVisible();
  await expect(chancellor.view.getByTestId(TESTIDS.secrethitlerPublicResultDialog)).toContainText(
    `施行${enacted.policy === 'fascist' ? '法西斯' : '自由派'}政策`,
  );
  return { policy: enacted.policy, chancellorSeat };
}

async function handleInvestigation(
  rooms: readonly PlayerRoom[],
  presidentSeat: number,
  liberalSeats: readonly number[],
  investigatedSeats: Set<number>,
): Promise<void> {
  const president = rooms[presidentSeat]!;
  const page = president.view;
  // The power must be used: the president's seats are live, with no key to press first.
  await president.expectSeatPickHint('点座位调查');
  const targetSeat = liberalSeats.find(
    (seat) => seat !== presidentSeat && !investigatedSeats.has(seat),
  );
  if (targetSeat === undefined) throw new Error('No eligible Secret Hitler investigation target');
  await page.getByTestId(TESTIDS.seatTilePressable(targetSeat)).click();
  const investigated = await pressPromptButton(page, {
    title: `调查${targetSeat + 1}号？`,
    buttonIndex: 1,
    command: 'secrethitler.action.investigate',
  });
  const resultDialog = page.getByTestId(TESTIDS.secrethitlerInvestigationResultDialog);
  await expect(resultDialog, investigated.uiMessage('the private result shown')).toBeVisible();
  await expect(page.getByTestId(TESTIDS.secrethitlerInvestigationResultTitle)).toHaveText(
    '私密调查结果',
  );
  await expect(page.getByTestId(TESTIDS.secrethitlerInvestigationResultFaction)).toContainText(
    '自由派',
  );
  const observer = rooms.find((_, seat) => seat !== presidentSeat);
  if (observer === undefined) throw new Error('Missing observer for investigation privacy check');
  await observer.expectPhase('investigationResult', BROADCAST_SETTLE_MS);
  await expect(
    observer.view.getByTestId(TESTIDS.secrethitlerInvestigationResultDialog),
  ).toHaveCount(0);
  const acknowledged = await awaitCommit(
    page,
    'secrethitler.action.acknowledgeInvestigation',
    page.getByTestId(TESTIDS.secrethitlerInvestigationAcknowledge),
  );
  await expect(resultDialog, acknowledged.uiMessage('the private result closed')).toBeHidden();
  investigatedSeats.add(targetSeat);
}

async function handleSpecialElection(
  rooms: readonly PlayerRoom[],
  presidentSeat: number,
  liberalSeats: readonly number[],
): Promise<number> {
  const president = rooms[presidentSeat]!;
  // The power must be used: the president's seats are live, with no key to press first.
  await president.expectSeatPickHint('点座位指定下任总统');
  const targetSeat = liberalSeats.find((seat) => seat !== presidentSeat);
  if (targetSeat === undefined) throw new Error('No liberal seat for special election');
  await president.view.getByTestId(TESTIDS.seatTilePressable(targetSeat)).click();
  await pressPromptButton(president.view, {
    title: `指定${targetSeat + 1}号为下任总统？`,
    buttonIndex: 1,
    command: 'secrethitler.action.specialElection',
  });
  return targetSeat;
}

async function handleExecution(
  rooms: readonly PlayerRoom[],
  presidentSeat: number,
  hitlerSeat: number,
  liberalSeats: readonly number[],
  executedSeats: Set<number>,
): Promise<void> {
  const president = rooms[presidentSeat]!;
  // The power must be used: the president's seats are live, with no key to press first.
  await president.expectSeatPickHint('点座位处决');
  const targetSeat = liberalSeats.find(
    (seat) => seat !== presidentSeat && !executedSeats.has(seat),
  );
  if (targetSeat === undefined || targetSeat === hitlerSeat)
    throw new Error('No eligible non-Hitler execution target');
  await president.view.getByTestId(TESTIDS.seatTilePressable(targetSeat)).click();
  await pressPromptButton(president.view, {
    title: `处决${targetSeat + 1}号？`,
    buttonIndex: 1,
    command: 'secrethitler.action.execute',
  });
  executedSeats.add(targetSeat);
}

/**
 * After the acting page's own receipt moved the round on: the actor reaches `phase` from its
 * receipt, the host from the broadcast.
 */
async function expectAdvanced(
  rooms: readonly PlayerRoom[],
  actorSeat: number,
  phase: Phase,
): Promise<void> {
  await rooms[actorSeat]!.expectPhase(phase, UI_SETTLE_MS);
  await rooms[0]!.expectPhase(phase, BROADCAST_SETTLE_MS);
}

async function createPlayerRoom(
  rooms: readonly PlayerRoom[],
  voteMode: 'public' | 'secret',
  playerCount: 5 | 10,
): Promise<RoleName[]> {
  const host = rooms[0]!;
  const hostPage = host.view;
  expect(rooms).toHaveLength(playerCount);
  await test.step(`create a ${playerCount}-player ${voteMode}-vote room`, async () => {
    await new HomePage(hostPage).clickCreateRoom('secrethitler');
    await expect(hostPage.getByTestId(TESTIDS.gameConfigScreenRoot('secrethitler'))).toBeVisible({
      timeout: ROUTE_CHUNK_LOAD_MS,
    });
    const count = hostPage.getByTestId(TESTIDS.gameConfigField('secrethitler', 'numberOfPlayers'));
    await expect(count).toHaveValue('8');
    const changeCount = hostPage.getByTestId(
      playerCount > 8
        ? TESTIDS.gameConfigFieldIncrement('secrethitler', 'numberOfPlayers')
        : TESTIDS.gameConfigFieldDecrement('secrethitler', 'numberOfPlayers'),
    );
    for (let change = 0; change < Math.abs(playerCount - 8); change += 1) await changeCount.click();
    await expect(count).toHaveValue(String(playerCount));
    await hostPage
      .getByTestId(TESTIDS.gameConfigFieldOption('secrethitler', 'voteMode', voteMode))
      .click();
    await hostPage.getByTestId(TESTIDS.gameConfigSubmit('secrethitler')).click();
    await host.waitForReady('created');
  });

  await test.step(`seat all ${playerCount} real players`, async () => {
    const code = await host.getRoomCode();
    await host.seatAt(0);
    for (let seat = 1; seat < playerCount; seat += 1) {
      await rooms[seat]!.joinViaCode(code);
      await rooms[seat]!.seatAt(seat);
    }
    // The last seat is another page's receipt.
    await host.expectRoomAction(TESTIDS.assignRolesButton, '分配角色', BROADCAST_SETTLE_MS);
  });

  return test.step('assign and privately view every role', async () => {
    await host.prepareRoles();
    const roles: RoleName[] = [];
    for (const room of rooms) roles.push(await viewAndCaptureRole(room));
    expect(roles.filter((role) => role === '自由派')).toHaveLength(playerCount === 5 ? 3 : 6);
    expect(roles.filter((role) => role === '法西斯')).toHaveLength(playerCount === 5 ? 1 : 3);
    expect(roles.filter((role) => role === '希特勒')).toHaveLength(1);
    // The last role.viewed is another page's receipt.
    await host.expectRoomAction(TESTIDS.startGameButton, '开始游戏', BROADCAST_SETTLE_MS);
    return roles;
  });
}

async function startMatchAndConfirmNight(
  rooms: readonly PlayerRoom[],
  roles: readonly RoleName[],
): Promise<void> {
  const host = rooms[0]!;
  const hitlerSeat = roles.indexOf('希特勒');
  const fascistSeats = roles
    .map((role, seat) => (role === '法西斯' ? seat : -1))
    .filter((seat) => seat >= 0);

  await test.step('start and confirm the first-night fascist recognition', async () => {
    // game.begin queues the night-start narration (gameplay.ts beginSecrethitlerNight).
    const beforeNight = await markBeforeNarration(host.view);
    await host.startGame();
    await host.expectPhase('night', UI_SETTLE_MS);
    await awaitNarrationReleased(host.view, beforeNight);
    // The last recognition submit lands election and queues the close-and-dawn narration in one
    // commit (nightProgression.ts); its ack on the host is the end of the night.
    const beforeDawn = await markBeforeNarration(host.view);
    for (const fascistSeat of fascistSeats) {
      await confirmNightInfo(
        rooms[fascistSeat]!.view,
        [...fascistSeats, hitlerSeat].filter((seat) => seat !== fascistSeat),
      );
    }
    if (rooms.length <= 6) await confirmNightInfo(rooms[hitlerSeat]!.view, fascistSeats);
    await awaitNarrationReleased(host.view, beforeDawn);
    await host.expectPhase('election', UI_SETTLE_MS);
  });
}

/**
 * Open a government: the host stands in `election` (the previous step synced it); the president
 * reaches it from the same broadcast and nominates.
 */
async function openGovernment(
  rooms: readonly PlayerRoom[],
  preferredChancellors: readonly number[],
): Promise<number> {
  const presidentSeat = await findSeatWithMarker(rooms[0]!.view, rooms.length, 'president');
  const president = rooms[presidentSeat]!;
  await president.expectPhase('election', BROADCAST_SETTLE_MS);
  await president.nominate(presidentSeat, preferredChancellors);
  return presidentSeat;
}

async function playFullMatch(
  rooms: readonly PlayerRoom[],
  roles: readonly RoleName[],
): Promise<void> {
  const hitlerSeat = roles.indexOf('希特勒');
  const liberalSeats = roles
    .map((role, seat) => (role === '自由派' ? seat : -1))
    .filter((seat) => seat >= 0);
  let fascistPolicies = 0;
  let liberalPolicies = 0;
  let vetoUsed = false;
  const investigatedSeats = new Set<number>();
  const executedSeats = new Set<number>();

  for (let government = 0; government < 20; government += 1) {
    const finished = await test.step(`government ${government + 1}`, async () => {
      const presidentSeat = await openGovernment(rooms, liberalSeats);
      const votes = rooms.map((_, seat) =>
        government === 0 && seat >= 4 ? ('nein' as const) : ('ja' as const),
      );
      if (government === 0) {
        await voteAll(rooms, executedSeats, votes, {
          voteMode: 'public',
          nextPhase: 'election',
          changeFirstVote: true,
        });
        return false;
      }
      await voteAll(rooms, executedSeats, votes, {
        voteMode: 'public',
        nextPhase: 'legislativePresident',
      });

      const enacted = await legislate(rooms, presidentSeat, fascistPolicies >= 5 && !vetoUsed);
      if (enacted === null) {
        vetoUsed = true;
        return false;
      }
      if (enacted.policy === 'fascist') {
        fascistPolicies += 1;
      } else {
        liberalPolicies += 1;
      }
      const policyResult = `施行${enacted.policy === 'fascist' ? '法西斯' : '自由派'}政策`;
      if (fascistPolicies === 6 || liberalPolicies === 5) {
        await expectResultSettled(rooms, enacted.chancellorSeat, 'ended', null);
        return true;
      }
      if (enacted.policy === 'liberal') {
        await expectResultSettled(rooms, enacted.chancellorSeat, 'election', policyResult);
        return false;
      }

      await expectResultSettled(rooms, enacted.chancellorSeat, 'executive', policyResult);
      if (fascistPolicies <= 2) {
        await handleInvestigation(rooms, presidentSeat, liberalSeats, investigatedSeats);
      } else if (fascistPolicies === 3) {
        const selectedPresident = await handleSpecialElection(rooms, presidentSeat, liberalSeats);
        await expectAdvanced(rooms, presidentSeat, 'election');
        expect(await findSeatWithMarker(rooms[0]!.view, rooms.length, 'president')).toBe(
          selectedPresident,
        );
        return false;
      } else {
        await handleExecution(rooms, presidentSeat, hitlerSeat, liberalSeats, executedSeats);
      }
      await expectAdvanced(rooms, presidentSeat, 'election');
      return false;
    });
    if (finished) return;
  }
  throw new Error(
    `Secret Hitler did not finish after 20 governments: ${liberalPolicies} liberal policies, ${fascistPolicies} fascist policies, veto used: ${vetoUsed}`,
  );
}

/** The host stands in `ended` (playFullMatch synced every page to it). */
async function reviewAndRestart(host: PlayerRoom, hitlerSeat: number): Promise<void> {
  const hostPage = host.view;
  await test.step('verify ended state, review and restart', async () => {
    await host.clickRoomAction(TESTIDS.roomReviewOpenButton);
    const hostReview = hostPage.getByTestId(TESTIDS.roomReviewDialog);
    await expect(hostReview).toBeVisible();
    // Scoped to the dialog: the review's offscreen export stage renders the same pages.
    await expect(hostReview.getByTestId(TESTIDS.roomReviewRosterRow(hitlerSeat))).toBeVisible();
    await hostPage.getByTestId(TESTIDS.roomDialogCloseButton).click();

    await host.returnToLobby();
  });
}

test.describe.configure({ mode: 'default' });
test.setTimeout(1_200_000);

test.describe('Secret Hitler', () => {
  test('10 real players complete a full match, review and restart', async ({
    browser,
  }, testInfo) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
    const pages = fixture.pages;
    const rooms = pages.map((page) => new PlayerRoom(page));

    try {
      await Promise.all(pages.map((page) => page.setViewportSize(VIEWPORT)));

      const roles = await createPlayerRoom(rooms, 'public', 10);

      const hitlerSeat = roles.indexOf('希特勒');
      await startMatchAndConfirmNight(rooms, roles);
      await playFullMatch(rooms, roles);

      await reviewAndRestart(rooms[0]!, hitlerSeat);
      await testInfo.attach('secrethitler-full-match', {
        body: await pages[0].screenshot(),
        contentType: 'image/png',
      });
    } finally {
      await closeAll(fixture);
    }
  });

  test('10 real players see aggregate secret votes and chaos after three rejections', async ({
    browser,
  }) => {
    const fixture = await createPlayerContexts(browser, PLAYER_COUNT);
    const pages = fixture.pages;
    const rooms = pages.map((page) => new PlayerRoom(page));

    try {
      await Promise.all(pages.map((page) => page.setViewportSize(VIEWPORT)));
      const roles = await createPlayerRoom(rooms, 'secret', 10);
      await startMatchAndConfirmNight(rooms, roles);

      const liberalSeats = roles
        .map((role, seat) => (role === '自由派' ? seat : -1))
        .filter((seat) => seat >= 0);
      for (let rejection = 0; rejection < 3; rejection += 1) {
        await test.step(`secret rejection ${rejection + 1}`, async () => {
          await openGovernment(rooms, liberalSeats);
          const votes = rooms.map((_, seat) => (seat < 4 ? ('ja' as const) : ('nein' as const)));
          // The third rejection enacts the top policy in the same window (gameplay.ts settleVote);
          // the first chaos policy can neither win nor grant a power.
          await voteAll(rooms, new Set<number>(), votes, {
            voteMode: 'secret',
            nextPhase: 'election',
            chaos: rejection === 2,
          });
        });
      }
    } finally {
      await closeAll(fixture);
    }
  });

  test('5 real players privately inspect policies and elect Hitler', async ({ browser }) => {
    const fixture = await createPlayerContexts(browser, 5);
    const pages = fixture.pages;
    const rooms = pages.map((page) => new PlayerRoom(page));

    try {
      await Promise.all(pages.map((page) => page.setViewportSize(VIEWPORT)));
      const roles = await createPlayerRoom(rooms, 'public', 5);
      await startMatchAndConfirmNight(rooms, roles);
      const liberalSeats = roles
        .map((role, seat) => (role === '自由派' ? seat : -1))
        .filter((seat) => seat >= 0);
      const hitlerSeat = roles.indexOf('希特勒');
      let fascistPolicies = 0;
      let policyPreviewed = false;
      for (let government = 0; government < 5; government += 1) {
        const previewed =
          await test.step(`government ${government + 1} toward policy preview`, async () => {
            const presidentSeat = await openGovernment(rooms, liberalSeats);
            await voteAll(
              rooms,
              new Set<number>(),
              rooms.map(() => 'ja' as const),
              { voteMode: 'public', nextPhase: 'legislativePresident' },
            );
            const result = await legislate(rooms, presidentSeat, false);
            if (result === null) throw new Error('Unexpected veto in policy preview setup');
            if (result.policy === 'fascist') fascistPolicies += 1;
            const policyResult = `施行${result.policy === 'fascist' ? '法西斯' : '自由派'}政策`;
            if (fascistPolicies < 3) {
              // Before the third fascist policy a 5-player board grants no power.
              await expectResultSettled(rooms, result.chancellorSeat, 'election', policyResult);
              return false;
            }

            await expectResultSettled(rooms, result.chancellorSeat, 'executive', policyResult);
            const president = rooms[presidentSeat]!;
            const presidentPage = president.view;
            await president.openGameAction('政策预览');
            // 查看 is the room action's own confirmation of an open key (secrethitlerRoomAdapter.ts).
            await pressPromptButton(presidentPage, {
              title: '查看政策预览？',
              buttonIndex: 1,
              buttonLabel: '查看',
              command: null,
            });
            await expect(
              presidentPage.getByTestId(TESTIDS.secrethitlerPolicyPeekModal),
            ).toBeVisible();
            for (let index = 0; index < 3; index += 1) {
              await expect(
                presidentPage.getByTestId(TESTIDS.secrethitlerPolicyPeekCard(index)),
              ).toHaveAttribute('alt', /^(自由派|法西斯)$/);
            }
            const observer = rooms.find((_, seat) => seat !== presidentSeat);
            if (observer === undefined) throw new Error('Missing policy preview observer');
            // expectResultSettled synced every page to executive: the observer's absence check
            // reads a settled board.
            await expect(
              observer.view.getByTestId(TESTIDS.secrethitlerPolicyPeekModal),
            ).toHaveCount(0);
            await awaitCommit(
              presidentPage,
              'secrethitler.action.acknowledgePolicyPeek',
              presidentPage.getByTestId(TESTIDS.secrethitlerPolicyPeekAcknowledge),
            );
            await expectAdvanced(rooms, presidentSeat, 'election');
            return true;
          });
        if (previewed) {
          policyPreviewed = true;
          break;
        }
      }
      if (!policyPreviewed)
        throw new Error(
          `Policy preview not reached after five governments: ${fascistPolicies} fascist policies`,
        );

      await test.step('elect Hitler after three fascist policies', async () => {
        const eliminatedSeats = new Set<number>();
        let presidentSeat = await findSeatWithMarker(rooms[0]!.view, rooms.length, 'president');
        if (presidentSeat === hitlerSeat) {
          await openGovernment(rooms, liberalSeats);
          await voteAll(
            rooms,
            new Set<number>(),
            rooms.map(() => 'ja' as const),
            { voteMode: 'public', nextPhase: 'legislativePresident' },
          );
          const result = await legislate(rooms, presidentSeat, false);
          if (result === null) throw new Error('Unexpected veto before Hitler election');
          const policyResult = `施行${result.policy === 'fascist' ? '法西斯' : '自由派'}政策`;
          if (result.policy === 'fascist') {
            await expectResultSettled(rooms, result.chancellorSeat, 'executive', policyResult);
            await handleExecution(rooms, presidentSeat, hitlerSeat, liberalSeats, eliminatedSeats);
            await expectAdvanced(rooms, presidentSeat, 'election');
          } else {
            await expectResultSettled(rooms, result.chancellorSeat, 'election', policyResult);
          }
          presidentSeat = await findSeatWithMarker(rooms[0]!.view, rooms.length, 'president');
        }
        const president = rooms[presidentSeat]!;
        await president.expectPhase('election', BROADCAST_SETTLE_MS);
        await president.nominate(presidentSeat, [hitlerSeat]);
        await voteAll(
          rooms,
          eliminatedSeats,
          rooms.map(() => 'ja' as const),
          { voteMode: 'public', nextPhase: 'ended' },
        );
        await rooms[0]!.clickRoomAction(TESTIDS.roomReviewOpenButton);
        await expect(pages[0].getByTestId(TESTIDS.roomReviewDialog)).toContainText(
          '法西斯政策达到三张后，希特勒当选总理',
        );
      });
    } finally {
      await closeAll(fixture);
    }
  });
});
