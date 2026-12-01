import { expect, test } from '@playwright/test';

import { TESTIDS } from '../../packages/web/src/testids';
import { closeAll } from '../fixtures/app.fixture';
import { setupNPlayerGame } from '../helpers/multi-player';
import { dismissPrompt, viewLastNightInfo, waitForHostAudioAck } from '../helpers/night-driver';
import { runNightFlowLoop } from '../pages/NightFlowPage';
import { RoomPage } from '../pages/RoomPage';
import { SheriffElectionPage } from '../pages/SheriffElectionPage';

test.setTimeout(300_000);

test('first-day sheriff election resolves a tie with public authoritative history', async ({
  browser,
}, testInfo) => {
  const setup = await setupNPlayerGame(browser, {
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

    const nightResult = await runNightFlowLoop(pages, testInfo, {
      screenshotInterval: 15,
    });
    expect(nightResult.phase).toBe('Day');
    await Promise.all(elections.map((election) => election.waitForPhase('报名上警')));

    await hostElection.expectDetailsClosed();
    // The phase flip queued the night-end announcement in the same
    // state write, so it is still playing now — and while narration
    // plays the action zone is hidden, so the registration-actions
    // assertion below would time out. Wait for the host's audio ack
    // (the server-side gate lifting) before asserting, like a host who
    // waits out the announcement.
    await waitForHostAudioAck(setup.hostCommands);
    await viewLastNightInfo(setup.hostPage);
    await dismissPrompt(setup.hostPage);
    await hostElection.expectHostRegistrationActions('register');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-desktop.png');
    const desktopViewport = setup.hostPage.viewportSize();
    if (desktopViewport === null) throw new Error('Sheriff E2E requires a viewport');
    await setup.hostPage.setViewportSize({ width: 320, height: 640 });
    await setup.hostPage.reload();
    await hostElection.expectHostRegistrationActions('register');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-dock-320.png');
    await setup.hostPage.setViewportSize({ width: 390, height: 844 });
    await setup.hostPage.reload();
    await hostElection.expectHostRegistrationActions('register');
    await hostRoom.screenshot(testInfo, 'sheriff-election-host-registration-dock.png');
    await hostElection.openDetails();
    await hostRoom.screenshot(testInfo, 'sheriff-election-compact.png');
    await hostElection.closeDetails();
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
    await Promise.all(elections.map((election) => election.expectRegisteredOrder([3, 1, 2])));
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
    await fourthElection.voteFor(0);
    await hostElection.expectVoteProgress('1/2 已提交');
    await hostElection.expectOpenBallotsHidden();
    await thirdElection.openNoteDraft('未提交的投票笔记');

    await fifthElection.voteFor(1);
    await hostElection.expectVoteProgress('2/2 已提交');
    await hostElection.expectPendingSeatsHidden();
    // HUD 倒计时：全员投完武装 5 秒，秒数递减，匹配范围不断言固定值。
    await hostElection.expectSettleCountdown(/已全部投票，[1-5] 秒后揭晓/);
    await hostElection.expectOpenBallotsHidden();

    // The result has a separate server-driven display window.
    await Promise.all(elections.map((election) => election.expectAutomaticResult('first')));
    await thirdElection.expectNoteDraftAndClose('未提交的投票笔记');
    await Promise.all(elections.map((election) => election.waitForPhase('平票发言')));
    await Promise.all(
      elections.map(async (election) => {
        await election.expectClosedRound('first', ['1号', '1 票', '2号']);
        await election.expectBallotGroups('first', [
          { candidate: 1, voters: [4] },
          { candidate: 2, voters: [5] },
        ]);
      }),
    );
    const runoffSpeakingInstruction = await hostElection.getSpeakingInstruction();
    expect(runoffSpeakingInstruction).toMatch(/^从 [12]号开始，(顺时针|逆时针)发言$/);
    await Promise.all(
      elections.map((election) => election.expectSpeakingInstruction(runoffSpeakingInstruction)),
    );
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

    await Promise.all(elections.map((election) => election.expectAutomaticResult('runoff')));
    await Promise.all(elections.map((election) => election.waitForPhase('竞选结束')));
    await Promise.all(
      elections.map(async (election) => {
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
    // The night has ended and the Host has read its information: it stays reachable as a query.
    await hostRoom.expectRoomAction(TESTIDS.lastNightInfoButton, '查看昨夜信息');
    await hostRoom.screenshot(testInfo, 'sheriff-election-completed.png');
  } finally {
    await closeAll(setup.fixture);
  }
});
