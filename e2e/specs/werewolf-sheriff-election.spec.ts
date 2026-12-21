import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll, expect, test } from '../fixtures/app.fixture';
import { awaitNarrationReleased, markBeforeNarration } from '../helpers/command-frames';
import { setupNPlayerGameWithRoles } from '../helpers/multi-player';
import {
  dismissPrompt,
  driveWolfEmptyVote,
  findRolePageIndex,
  viewLastNightInfo,
  waitForNightEnd,
  waitForRoleTurn,
} from '../helpers/night-driver';
import { RoomPage } from '../pages/RoomPage';
import { SheriffElectionPage } from '../pages/SheriffElectionPage';

test.setTimeout(300_000);

/** The room's arrangement and where its action zone stands (DESIGN.md Room arrangement). */
async function expectZonePlacement(
  room: RoomPage,
  arrangement: 'split' | 'column',
  placement: 'side' | 'dock',
) {
  expect(await room.arrangement()).toBe(arrangement);
  await expect(room.actionZone).toHaveAttribute('data-placement', placement);
}

test('first-day sheriff election resolves a tie with public authoritative history', async ({
  browser,
}, testInfo) => {
  const setup = await setupNPlayerGameWithRoles(browser, {
    playerCount: 5,
    configureTemplate: async (config) =>
      config.configureCustomTemplate({ wolves: 1, villagers: 4 }),
    isSheriffElectionEnabled: true,
  });

  try {
    const pages = setup.fixture.pages;
    const hostElection = new SheriffElectionPage(pages[0]);
    const secondElection = new SheriffElectionPage(pages[1]!);
    const thirdElection = new SheriffElectionPage(pages[2]!);
    const fourthElection = new SheriffElectionPage(pages[3]!);
    const fifthElection = new SheriffElectionPage(pages[4]!);
    const elections = [hostElection, secondElection, thirdElection, fourthElection, fifthElection];
    const hostRoom = new RoomPage(setup.hostPage);

    // The board's only night step is the wolf's: its empty vote ends the night (平安夜), and
    // the same state write flips to the day and queues the night-end narration. The mark is
    // taken before that vote, so the host's acks of every batch it triggered are awaited below.
    const wolfIdx = findRolePageIndex(setup.roleMap, '狼人');
    expect(wolfIdx, 'Wolf page should be identified').not.toBe(-1);
    await waitForRoleTurn(pages[wolfIdx]!, 'wolfKill', pages);
    const beforeNightEnd = await markBeforeNarration(setup.hostPage);
    await driveWolfEmptyVote(pages, [wolfIdx]);
    await waitForNightEnd(pages);
    await Promise.all(elections.map((election) => election.waitForPhase('报名上警')));

    await hostElection.expectDetailsClosed();
    // While narration plays the action zone is hidden, so the registration actions below wait
    // for the host to acknowledge the night-end narration (the server-side gate lifting), like
    // a host who waits out the announcement.
    await awaitNarrationReleased(setup.hostPage, beforeNightEnd);
    await viewLastNightInfo(setup.hostPage);
    // The first view of 昨夜信息: its 知道了 is the submit key of werewolf.lastNightInfo.confirm.
    await dismissPrompt(setup.hostPage, {
      title: '昨夜信息',
      command: 'werewolf.lastNightInfo.confirm',
    });
    await hostElection.expectHostRegistrationActions('register');
    // The desktop window splits the room: the action zone is a card in the side column.
    await expectZonePlacement(hostRoom, 'split', 'side');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-desktop.png');
    const desktopViewport = setup.hostPage.viewportSize();
    if (desktopViewport === null) throw new Error('Sheriff E2E requires a viewport');
    await setup.hostPage.setViewportSize({ width: 320, height: 640 });
    await setup.hostPage.reload();
    await hostElection.expectHostRegistrationActions('register');
    await expectZonePlacement(hostRoom, 'column', 'dock');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-dock-320.png');
    await setup.hostPage.setViewportSize({ width: 390, height: 844 });
    await setup.hostPage.reload();
    await hostElection.expectHostRegistrationActions('register');
    await expectZonePlacement(hostRoom, 'column', 'dock');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-dock.png');
    // The details hold only settled rounds (design §14.4): no key while registration is open.
    await hostElection.expectDetailsUnavailable();
    await setup.hostPage.setViewportSize(desktopViewport);
    await setup.hostPage.reload();
    await hostElection.waitForPhase('报名上警');
    await hostElection.expectDetailsClosed();

    await thirdElection.register();
    await hostElection.register();
    await hostElection.expectHostRegistrationActions('cancel');
    await secondElection.register();
    await Promise.all(elections.map((election) => election.expectCandidateRecordsHidden()));

    await hostElection.endRegistration();
    await Promise.all(elections.map((election) => election.waitForPhase('竞选发言')));
    const candidateSpeakingInstruction = await hostElection.getSpeakingInstruction();
    expect(candidateSpeakingInstruction).toMatch(/^从 [123]号开始，(顺时针|逆时针)发言$/);
    await Promise.all(
      elections.map((election) => election.expectSpeakingInstruction(candidateSpeakingInstruction)),
    );

    await thirdElection.withdraw();
    await Promise.all(elections.map((election) => election.expectWithdrawnSeat(3)));

    await hostElection.advance();
    await Promise.all(elections.map((election) => election.waitForPhase('首轮投票')));

    await hostElection.expectCanVote(false);
    await secondElection.expectCanVote(false);
    await thirdElection.expectCanVote(false);
    await fourthElection.expectCanVote(true);
    await fifthElection.expectCanVote(true);

    await fourthElection.voteFor(1);
    await hostElection.expectVoteProgress('1/2 已提交');
    // 详情中只剩 5 号没投（0-based 座位 4）。
    await hostElection.expectPendingSeatVisible(4);
    // Changing the vote is committed (voteFor returns its receipt) and leaves the tally as is.
    await fourthElection.voteFor(0);
    await hostElection.expectVoteProgress('1/2 已提交');
    await hostElection.expectOpenBallotsHidden();
    await thirdElection.openNoteDraft('未提交的投票笔记');

    await fifthElection.voteFor(1);
    await hostElection.expectVoteProgress('2/2 已提交');
    await hostElection.expectPendingSeatsHidden();
    // HUD 倒计时：全员投完武装 5 秒，秒数递减，匹配范围不断言固定值。The window is short, so
    // it is asserted on the host only, after the last vote's receipt (fifthElection.voteFor).
    await hostElection.expectSettleCountdown(/已全部投票，[1-5] 秒后揭晓/);
    await hostElection.expectOpenBallotsHidden();

    // The result has a separate server-driven display window: observed on the host; every page
    // asserts the phase after it.
    await hostElection.expectAutomaticResult('first');
    await Promise.all(elections.map((election) => election.waitForPhase('平票发言')));
    // The result dismissed itself with the phase flip; the unsubmitted note outlived it.
    await thirdElection.expectNoteDraftAndClose('未提交的投票笔记');
    const runoffSpeakingInstruction = await hostElection.getSpeakingInstruction();
    expect(runoffSpeakingInstruction).toMatch(/^从 [12]号开始，(顺时针|逆时针)发言$/);
    await Promise.all(
      elections.map((election) => election.expectSpeakingInstruction(runoffSpeakingInstruction)),
    );
    // 平票发言期：首轮已结算，警长详情可看首轮票型（用户 2026-12-05 19:46）。
    await thirdElection.expectClosedRound('first', ['1号', '1 票', '2号']);
    await thirdElection.closeDetails();
    await hostElection.advance();
    await Promise.all(elections.map((election) => election.waitForPhase('平票投票')));

    await hostElection.expectCanVote(false);
    await secondElection.expectCanVote(false);
    await thirdElection.expectCanVote(true);
    await fourthElection.expectCanVote(true);
    await fifthElection.expectCanVote(true);

    await thirdElection.voteFor(0);
    await fourthElection.voteFor(0);
    await fifthElection.voteFor(0);
    await hostElection.expectVoteProgress('3/3 已提交');
    await hostElection.expectPendingSeatsHidden();
    await hostElection.expectSettleCountdown(/已全部投票，[1-5] 秒后揭晓/);

    await hostElection.expectAutomaticResult('runoff');
    await Promise.all(elections.map((election) => election.waitForPhase('竞选结束')));
    await Promise.all(
      elections.map(async (election) => {
        await election.expectRegisteredOrder([3, 1, 2]);
        await election.expectClosedRound('first', ['1号', '1 票', '2号']);
        await election.expectBallotGroups('first', [
          { candidate: 1, voters: [4] },
          { candidate: 2, voters: [5] },
        ]);
        await election.expectClosedRound('runoff', ['1号', '3 票', '2号', '0 票']);
        await election.expectBallotGroups('runoff', [
          { candidate: 1, voters: [3, 4, 5] },
          { candidate: 2, voters: [] },
        ]);
        await election.expectResult('1号');
      }),
    );

    await hostElection.closeDetails();
    // The night has ended and the Host has read its information: its record lookup (design A8).
    await hostRoom.expectZoneAction(TESTIDS.lastNightInfoButton, '昨夜信息');
    await hostRoom.screenshot(testInfo, 'sheriff-election-completed.png');
  } finally {
    await closeAll(setup.fixture);
  }
});
