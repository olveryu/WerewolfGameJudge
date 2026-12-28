/** Screen-level coverage for the adaptive first-day sheriff-election composition. */

import type { SheriffElectionState } from '@game-judge/game-engine/games/werewolf/public';
import { GameStatus, sheriffDecisionId } from '@game-judge/game-engine/games/werewolf/public';
import { botSeatOccupant } from '@game-judge/game-engine/platform/room/seating/roster';
import { act, fireEvent, waitFor, within } from '@testing-library/react';

import {
  click,
  createReactiveWerewolfRoomMock,
  createWerewolfRoomMock,
  mountWerewolfRoom,
  openRoomMenu,
  pressRoomMenuRow,
  recordAlerts,
  RoomScreenTestHarness,
} from '@/games/werewolf/room/__tests__/harness';
import { boardSnapshot } from '@/games/werewolf/room/__tests__/harness/boardTestUtils';
import { playBoardNight } from '@/games/werewolf/room/__tests__/harness/engineNight';
import { TESTIDS } from '@/testids';

vi.mock('@/contexts/AuthContext', () => import('./harness/testAuthContext'));

const WIDE_VIEWPORT_WIDTH = 1200;

function createDayRoomMock(
  sheriffElection: SheriffElectionState,
  nightReviewAllowedSeats: readonly number[] = [],
  isHost = false,
  mySeat = 3,
) {
  return createWerewolfRoomMock({
    schemaId: 'seerCheck',
    currentActionRole: 'seer',
    myRole: 'villager',
    mySeat,
    numberOfPlayers: 4,
    isHost,
    gameStateOverrides: {
      status: GameStatus.Day,
      rules: { isSheriffElectionEnabled: true },
      sheriffElection,
      nightReviewAllowedSeats,
    },
    hookOverrides: { roomStatus: GameStatus.Day },
  });
}

const FIRST_VOTE: SheriffElectionState = {
  phase: 'firstVote',
  decisionSerial: 3,
  registeredSeats: [0, 1],
  withdrawnSeats: [],
  completedRounds: [],
  candidateSeats: [0, 1],
  eligibleVoterSeats: [2, 3],
  ballots: {},
};

function confirmedAnnouncementRoom(status: GameStatus.Day | GameStatus.Ended, isHost: boolean) {
  const { templateRoles, players, nightState } = playBoardNight(
    ['crow', 'silenceElder', 'votebanElder', 'villager'],
    { isQuiet: true },
  );
  return createWerewolfRoomMock({
    schemaId: 'seerCheck',
    currentActionRole: 'seer',
    myRole: 'villager',
    mySeat: 3,
    numberOfPlayers: 4,
    isHost,
    gameStateOverrides: {
      status,
      ...(status === GameStatus.Day ? { sheriffElection: FIRST_VOTE } : {}),
      templateRoles,
      players,
      nightState,
      lastNightInfoConfirmed: true,
      nightReviewAllowedSeats: isHost ? [] : [3],
    },
  });
}

describe('WerewolfRoomScreen sheriff-election composition', () => {
  it.each([
    { isHost: false, offset: 5000, expected: '5 秒后揭晓' },
    { isHost: false, offset: 0, expected: '揭晓中…' },
    { isHost: false, offset: -5000, expected: '揭晓中…' },
    { isHost: true, offset: -5000, expected: '揭晓中…' },
  ])(
    'shows one reveal for a candidate at $offset ms (host: $isHost)',
    async ({ isHost, offset, expected }) => {
      const screen = await mountWerewolfRoom(
        createDayRoomMock(
          { ...FIRST_VOTE, ballots: { 2: 0, 3: null }, deadline: Date.now() + offset },
          [],
          isHost,
          0,
        ),
      );
      expect(screen.getByRole('timer')).toHaveTextContent(expected);
      expect(document.body).not.toHaveTextContent('已投 2 / 2 票');
      expect(screen.queryByTestId(TESTIDS.sheriffOpenVoteButton)).toBeNull();
      expect(screen.queryByText('等待推进…')).toBeNull();
      if (offset >= 0) {
        expect(screen.queryByTestId(TESTIDS.stageSettleRescue)).toBeNull();
      } else if (isHost) {
        expect(screen.getByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeEnabled();
      } else {
        expect(screen.getByTestId(TESTIDS.stageSettleRescue)).toHaveTextContent('等待房主处理');
        expect(screen.queryByTestId(TESTIDS.stageSettleRescueRetryButton)).toBeNull();
      }
    },
  );

  it('shows the timed result above an open note and preserves its draft', async () => {
    const mock = createDayRoomMock(FIRST_VOTE);
    const screen = await mountWerewolfRoom(mock);
    await pressRoomMenuRow(screen, '笔记');
    const notes = within(await screen.findByRole('dialog', { name: '笔记' })).getByRole('textbox', {
      name: '投票记录',
    });
    fireEvent.change(notes, { target: { value: '测试草稿' } });
    const result: SheriffElectionState = {
      phase: 'result',
      decisionSerial: 4,
      registeredSeats: [0, 1],
      withdrawnSeats: [],
      completedRounds: [
        {
          round: 'first',
          candidateSeats: [0, 1],
          eligibleVoterSeats: [2, 3],
          ballots: { 2: 0, 3: null },
          voteCounts: { 0: 1, 1: 0 },
          abstainingSeats: [3],
        },
      ],
      deadline: Date.now() + 5000,
      next: { kind: 'final', result: { kind: 'elected', sheriffSeat: 0 } },
    };
    act(() =>
      mock.session.publishRoom(boardSnapshot({ ...mock.state, sheriffElection: result }, 2)),
    );
    const dialog = await screen.findByRole('dialog', { name: '警长竞选结果' });
    expect(screen.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveTextContent(
      '白天 · 警长竞选 · 1号 当选警长',
    );
    expect(dialog).toHaveTextContent('当选警长');
    expect(dialog).toHaveTextContent('弃票');
    expect(within(dialog).queryByRole('button', { name: '知道了' })).not.toBeInTheDocument();
    expect(notes).toHaveValue('测试草稿');
    act(() =>
      mock.session.publishRoom(
        boardSnapshot({ ...mock.state, sheriffElection: { ...result, deadline: Date.now() } }, 3),
      ),
    );
    expect(await screen.findByText('等待推进…')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: '警长竞选结果' })).toBeInTheDocument();
    act(() =>
      mock.session.publishRoom(
        boardSnapshot(
          {
            ...mock.state,
            status: GameStatus.Ended,
            sheriffElection: {
              phase: 'completed',
              decisionSerial: 8,
              registeredSeats: result.registeredSeats,
              withdrawnSeats: result.withdrawnSeats,
              completedRounds: result.completedRounds,
            },
            sheriffElectionResult: { kind: 'elected', sheriffSeat: 0 },
          },
          4,
        ),
      ),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: '警长竞选结果' })).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId(TESTIDS.sheriffElectionHudPhase)).toHaveTextContent(
      /^警长竞选结束 · 1号 当选警长$/,
    );
    expect(screen.getByRole('textbox', { name: '投票记录' })).toBe(notes);
    expect(notes).toHaveValue('测试草稿');
  });

  it('hands a seated player back to the table at dawn without a second host wait', async () => {
    const mock = createWerewolfRoomMock({
      schemaId: 'seerCheck',
      currentActionRole: 'seer',
      myRole: 'villager',
      mySeat: 1,
      isHost: false,
      numberOfPlayers: 4,
      gameStateOverrides: { status: GameStatus.Ended, rules: { isSheriffElectionEnabled: false } },
      hookOverrides: { roomStatus: GameStatus.Ended },
    });
    const screen = await mountWerewolfRoom(mock);
    expect(
      screen.getByText('天亮了，后续由现场主持').closest('.room-compact-status'),
    ).not.toBeNull();
    expect(screen.queryByText('等待房主操作')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看身份' })).toBeVisible();
    expect(screen.queryByTestId(TESTIDS.sheriffElectionHud)).not.toBeInTheDocument();
  });
  it('shows registration status once and keeps the details for the completed election', async () => {
    const mock = createWerewolfRoomMock({
      schemaId: 'seerCheck',
      currentActionRole: 'seer',
      myRole: 'villager',
      mySeat: 3,
      isViewerSeated: false,
      numberOfPlayers: 4,
      gameStateOverrides: {
        status: GameStatus.Day,
        rules: { isSheriffElectionEnabled: true },
        sheriffElection: {
          phase: 'registration',
          decisionSerial: 1,
          registeredSeats: [],
          withdrawnSeats: [],
          completedRounds: [],
        },
      },
      hookOverrides: { roomStatus: GameStatus.Day },
    });
    const screen = await mountWerewolfRoom(mock);
    expect(screen.getByTestId(TESTIDS.sheriffElectionHud)).toHaveTextContent(
      '白天 · 警长竞选 · 报名进行中',
    );
    // The details hold only settled rounds (design §14.4): registration has settled none yet.
    expect(screen.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
  });

  it('retains vote progress when the waiting message is summarized', async () => {
    const mock = createWerewolfRoomMock({
      schemaId: 'seerCheck',
      currentActionRole: 'seer',
      myRole: 'villager',
      mySeat: 0,
      numberOfPlayers: 4,
      gameStateOverrides: {
        status: GameStatus.Day,
        rules: { isSheriffElectionEnabled: true },
        sheriffElection: FIRST_VOTE,
      },
      hookOverrides: { roomStatus: GameStatus.Day },
    });
    const screen = await mountWerewolfRoom(mock);
    expect(screen.queryByText('等待投票完成')).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.sheriffElectionHud)).toHaveTextContent('已投 0 / 2 票');
    expect(screen.queryByTestId(TESTIDS.sheriffHudPendingSeats)).toBeNull();
    expect(screen.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
  });

  it('keeps registration in the step and identity in the lookup bar, none of them in the menu', async () => {
    const screen = await mountWerewolfRoom(
      createDayRoomMock({
        phase: 'registration',
        decisionSerial: 1,
        registeredSeats: [],
        withdrawnSeats: [],
        completedRounds: [],
      }),
    );

    expect(screen.getByTestId(TESTIDS.sheriffElectionHud)).toBeInTheDocument();
    const zone = within(screen.getByTestId(TESTIDS.roomActionZone));
    expect(zone.getByTestId(TESTIDS.sheriffRegisterButton)).toBeInTheDocument();
    expect(
      within(screen.getByTestId(TESTIDS.roomActionZoneLookups)).getByTestId(
        TESTIDS.roomViewIdentityButton,
      ),
    ).toHaveTextContent('查看身份');
    expect(zone.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.sheriffElectionHud).tagName).not.toBe('BUTTON');

    const menu = await openRoomMenu(screen);
    const rows = menu.getAllByRole('button').map((row) => row.textContent);
    expect(rows).not.toContain('查看身份');
    expect(menu.queryByTestId(TESTIDS.sheriffDetailsButton)).not.toBeInTheDocument();
  });

  it('opens the ballot on wide screens without turning seat taps into ballots', async () => {
    const mock = createDayRoomMock(FIRST_VOTE);
    const screen = await mountWerewolfRoom(mock, { viewportWidth: WIDE_VIEWPORT_WIDTH });

    expect(screen.queryByTestId(TESTIDS.sheriffElectionDialog)).not.toBeInTheDocument();
    expect(screen.getByTestId(TESTIDS.sheriffElectionHud)).toHaveTextContent('首轮投票中');

    await click(screen.getByTestId(TESTIDS.seatTilePressable(0)));
    expect(mock.dispatch).not.toHaveBeenCalled();

    await click(screen.getByTestId(TESTIDS.sheriffOpenVoteButton));
    const ballot = within(await screen.findByTestId(TESTIDS.sheriffVoteDialog));
    await click(ballot.getByTestId(TESTIDS.sheriffCandidateButton(0)));
    const taskId: unknown = expect.stringMatching(/^[0-9a-f-]{36}$/);
    await waitFor(() =>
      expect(mock.dispatch).toHaveBeenCalledWith(
        { type: 'werewolf.sheriff.vote', targetSeat: 0, decisionId: sheriffDecisionId(mock.state) },
        expect.objectContaining({ taskId }),
      ),
    );
  });

  it('keeps the vote and the shared review in the action zone for an authorized player', async () => {
    const screen = await mountWerewolfRoom(createDayRoomMock(FIRST_VOTE, [3]));

    const zone = within(screen.getByTestId(TESTIDS.roomActionZone));
    expect(zone.getByTestId(TESTIDS.sheriffOpenVoteButton)).toBeInTheDocument();
    expect(zone.getByTestId(TESTIDS.roomReviewOpenButton)).toBeEnabled();
    expect(
      (await openRoomMenu(screen)).queryByTestId(TESTIDS.roomReviewOpenButton),
    ).not.toBeInTheDocument();
  });

  it.each([
    {
      phase: 'registration',
      decisionSerial: 1,
      registeredSeats: [],
      withdrawnSeats: [],
      completedRounds: [],
    },
    {
      phase: 'candidateSpeech',
      decisionSerial: 2,
      registeredSeats: [0, 1],
      withdrawnSeats: [],
      completedRounds: [],
      speakingStartSeat: 0,
      speakingDirection: 'clockwise',
    },
    FIRST_VOTE,
  ] satisfies readonly SheriffElectionState[])(
    'lets the host grant review access from the action zone during $phase',
    async (election) => {
      const harness = new RoomScreenTestHarness();
      const detachAlerts = recordAlerts(harness);
      try {
        const mock = createDayRoomMock(election, [], true);
        const screen = await mountWerewolfRoom(mock);
        const cards = within(screen.getByTestId(TESTIDS.roomActionZone)).getAllByRole('button');
        expect(cards.indexOf(screen.getByTestId(TESTIDS.lastNightInfoButton))).toBeLessThan(
          cards.indexOf(screen.getByTestId(TESTIDS.shareReviewButton)),
        );
        await click(screen.getByTestId(TESTIDS.lastNightInfoButton));
        await harness.pressButton('查看');
        await harness.pressButton('知道了');
        expect(mock.dispatch).toHaveBeenCalledWith(
          { type: 'werewolf.lastNightInfo.confirm', gameSequence: mock.state.gameSequence },
          expect.anything(),
        );
        act(() =>
          mock.session.publishRoom(
            boardSnapshot({ ...mock.state, lastNightInfoConfirmed: true }, 2),
          ),
        );
        const hostHand = within(screen.getByTestId(TESTIDS.roomActionZone));
        await click(hostHand.getByTestId(TESTIDS.shareReviewButton));
        const picker = await screen.findByTestId(TESTIDS.shareReviewModal);
        const [firstSeat] = within(picker).getAllByRole('checkbox');
        if (firstSeat === undefined) throw new Error('Expected a player to authorize');
        await click(firstSeat);
        await click(within(picker).getByRole('button', { name: '确认' }));
        await waitFor(() =>
          expect(mock.dispatch).toHaveBeenCalledWith(
            {
              type: 'werewolf.review.share',
              gameSequence: mock.state.gameSequence,
              allowedSeats: [0],
            },
            expect.anything(),
          ),
        );
        await waitFor(() =>
          expect(screen.queryByTestId(TESTIDS.shareReviewModal)).not.toBeInTheDocument(),
        );
        if (election.phase === 'candidateSpeech') {
          expect(
            within(screen.getByTestId(TESTIDS.roomActionZone)).getByTestId(
              TESTIDS.sheriffSelfDestructButton,
            ),
          ).toBeInTheDocument();
        }
      } finally {
        detachAlerts();
      }
    },
  );

  it.each([GameStatus.Day, GameStatus.Ended] as const)(
    'keeps later notices inside the confirmed host lookup without submitting again (%s)',
    async (status) => {
      const harness = new RoomScreenTestHarness();
      const detachAlerts = recordAlerts(harness);
      try {
        const mock = confirmedAnnouncementRoom(status, true);
        const screen = await mountWerewolfRoom(mock);
        expect(screen.queryByTestId(TESTIDS.werewolfAnnouncementButton('silenceElder'))).toBeNull();
        const bar = within(screen.getByTestId(TESTIDS.roomActionZoneLookups));
        await click(bar.getByTestId(TESTIDS.lastNightInfoButton));
        await harness.pressButton('查看');
        const lookup = within(await screen.findByRole('dialog', { name: '昨夜信息' }));
        expect(lookup.getAllByText('警下发言时公布')).toHaveLength(2);
        expect(lookup.getByText('放逐投票时公布')).toBeInTheDocument();
        for (const [title, message] of [
          ['禁言信息', '昨夜没有禁言'],
          ['禁票信息', '昨夜没有禁票'],
          ['乌鸦信息', '昨夜没有诅咒'],
        ] as const) {
          expect(lookup.queryByText(message)).toBeNull();
          await click(lookup.getByText(`查看${title}`));
          expect(harness.getLastEvent()).toMatchObject({ title, message });
          await harness.pressButton('知道了');
        }
        await click(lookup.getByText('查看昨夜死讯'));
        expect(harness.getLastEvent()?.title).toBe('昨夜信息');
        await harness.pressButton('知道了');
        await click(lookup.getByRole('button', { name: '关闭昨夜信息' }));
        expect(mock.dispatch).not.toHaveBeenCalled();
      } finally {
        detachAlerts();
      }
    },
  );

  it('keeps the host lookup private even after review access is granted', async () => {
    const screen = await mountWerewolfRoom(confirmedAnnouncementRoom(GameStatus.Day, false));
    expect(screen.queryByTestId(TESTIDS.lastNightInfoButton)).toBeNull();
    expect(screen.queryByText(/禁言信息|禁票信息|乌鸦信息/)).toBeNull();
  });

  it('opens the confirmed dawn report directly without later announcements', async () => {
    const harness = new RoomScreenTestHarness();
    const detachAlerts = recordAlerts(harness);
    try {
      const mock = createDayRoomMock(FIRST_VOTE, [], true);
      const screen = await mountWerewolfRoom(mock);
      act(() =>
        mock.session.publishRoom(boardSnapshot({ ...mock.state, lastNightInfoConfirmed: true }, 2)),
      );
      await click(screen.getByTestId(TESTIDS.lastNightInfoButton));
      await harness.pressButton('查看');
      expect(harness.getLastEvent()).toMatchObject({ title: '昨夜信息', buttons: ['知道了'] });
      await harness.pressButton('知道了');
      expect(mock.dispatch).not.toHaveBeenCalled();
    } finally {
      detachAlerts();
    }
  });

  it('keeps authorization locked after a failed acknowledgement', async () => {
    const harness = new RoomScreenTestHarness();
    const detachAlerts = recordAlerts(harness);
    try {
      const mock = createDayRoomMock(FIRST_VOTE, [], true);
      mock.dispatch.mockResolvedValueOnce({
        kind: 'undelivered',
        commandId: 'confirmation',
        cause: 'network',
      });
      const screen = await mountWerewolfRoom(mock);
      await click(screen.getByTestId(TESTIDS.lastNightInfoButton));
      await harness.pressButton('查看');
      await harness.pressButton('知道了');
      expect(screen.getByTestId(TESTIDS.shareReviewButton)).toHaveAttribute(
        'aria-disabled',
        'true',
      );
    } finally {
      detachAlerts();
    }
  });

  it.each([
    { isViewerSeated: true, seats: [1, 2, 3] },
    { isViewerSeated: false, seats: [0, 1, 2, 3] },
  ])(
    'keeps review grants across bot takeover and release (seated: $isViewerSeated)',
    async ({ isViewerSeated, seats }) => {
      const mock = createWerewolfRoomMock({
        schemaId: 'seerCheck',
        currentActionRole: 'seer',
        myRole: 'villager',
        mySeat: 0,
        numberOfPlayers: 4,
        isHost: true,
        isViewerSeated,
        gameStateOverrides: {
          status: GameStatus.Ended,
          lastNightInfoConfirmed: true,
          nightReviewAllowedSeats: [1, 2],
        },
      });
      const screen = await mountWerewolfRoom(mock);
      act(() =>
        mock.session.publishRoom(
          boardSnapshot(
            { ...mock.state, roster: { ...mock.state.roster, 2: botSeatOccupant(2) } },
            2,
          ),
        ),
      );

      async function checkGrantPicker() {
        await waitFor(() => expect(screen.queryByTestId(TESTIDS.roomMenuSheet)).toBeNull());
        await click(screen.getByTestId(TESTIDS.shareReviewButton));
        const picker = within(await screen.findByTestId(TESTIDS.shareReviewModal));
        const rows = picker.getAllByRole('checkbox');
        expect(rows.map((row) => row.dataset.testid)).toEqual(seats.map(TESTIDS.shareReviewSeat));
        expect(rows.filter((row) => row.getAttribute('aria-checked') === 'true')).toEqual([
          picker.getByTestId(TESTIDS.shareReviewSeat(1)),
          picker.getByTestId(TESTIDS.shareReviewSeat(2)),
        ]);
        expect(picker.getByTestId(TESTIDS.shareReviewConfirmButton)).toHaveTextContent(/^确认$/);
        await click(picker.getByRole('button', { name: '取消' }));
        await waitFor(() => expect(screen.queryByTestId(TESTIDS.shareReviewModal)).toBeNull());
      }

      await checkGrantPicker();
      fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
      fireEvent.click(await screen.findByTestId(TESTIDS.roomBotEntry));
      fireEvent.click(screen.getByTestId(TESTIDS.roomBotSelect(2)));
      expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName(
        '菜单，正在接管 3 号位',
      );
      await checkGrantPicker();
      fireEvent.click(screen.getByTestId(TESTIDS.roomMenuButton));
      fireEvent.click(await screen.findByTestId(TESTIDS.roomBotEntry));
      fireEvent.click(screen.getByTestId(TESTIDS.controlledSeatReleaseButton));
      await waitFor(() =>
        expect(screen.getByTestId(TESTIDS.roomMenuButton)).toHaveAccessibleName('菜单'),
      );
      await checkGrantPicker();
    },
  );

  it('restores the host authorization step from an acknowledged room snapshot', async () => {
    const mock = createWerewolfRoomMock({
      schemaId: 'seerCheck',
      currentActionRole: 'seer',
      myRole: 'villager',
      mySeat: 0,
      numberOfPlayers: 4,
      isHost: true,
      gameStateOverrides: { status: GameStatus.Ended, lastNightInfoConfirmed: true },
    });
    const screen = await mountWerewolfRoom(mock);
    const hostHand = within(screen.getByTestId(TESTIDS.roomActionZone));
    expect(hostHand.getByTestId(TESTIDS.shareReviewButton)).not.toHaveAttribute('aria-disabled');
  });

  it.each([390, WIDE_VIEWPORT_WIDTH])(
    'keeps the Ended grant/review tools before restart at viewport width %s',
    async (viewportWidth) => {
      const harness = new RoomScreenTestHarness();
      const detachAlerts = recordAlerts(harness);
      try {
        const reactive = createReactiveWerewolfRoomMock({
          schemaId: 'seerCheck',
          currentActionRole: 'seer',
          myRole: 'villager',
          mySeat: 0,
          numberOfPlayers: 4,
          isHost: true,
          gameStateOverrides: { status: GameStatus.Ended },
        });
        const screen = await mountWerewolfRoom(reactive.mock, { viewportWidth });
        let hostHand = within(screen.getByTestId(TESTIDS.roomActionZone));
        expect(hostHand.queryByRole('list')).not.toBeInTheDocument();
        await click(hostHand.getByTestId(TESTIDS.lastNightInfoButton));
        await harness.pressButton('查看');
        await harness.pressButton('知道了');
        act(() =>
          reactive.simulateStateUpdate({
            gameStateOverrides: { status: GameStatus.Ended, lastNightInfoConfirmed: true },
          }),
        );
        hostHand = within(screen.getByTestId(TESTIDS.roomActionZone));
        expect(hostHand.queryByRole('list')).not.toBeInTheDocument();
        const choiceTestIds = new Set<string>([
          TESTIDS.roomReviewOpenButton,
          TESTIDS.shareReviewButton,
          TESTIDS.restartButton,
        ]);
        const choices = hostHand
          .getAllByRole('button')
          .filter((button) => choiceTestIds.has(button.dataset.testid ?? ''));
        // Step 2: 重新开始｜授权查看复盘 above (the awaited grant on the right); the review below
        // in the lookup bar, locked until a seat is granted.
        expect(choices.map((button) => button.dataset.testid)).toEqual([
          TESTIDS.restartButton,
          TESTIDS.shareReviewButton,
          TESTIDS.roomReviewOpenButton,
        ]);
        expect(hostHand.getByTestId(TESTIDS.roomReviewOpenButton)).toHaveAttribute(
          'aria-disabled',
          'true',
        );
        await click(hostHand.getByTestId(TESTIDS.shareReviewButton));
        const picker = await screen.findByTestId(TESTIDS.shareReviewModal);
        await click(within(picker).getByRole('button', { name: '取消' }));
        hostHand = within(screen.getByTestId(TESTIDS.roomActionZone));
        expect(hostHand.queryByRole('list')).not.toBeInTheDocument();

        act(() =>
          reactive.simulateStateUpdate({
            gameStateOverrides: {
              status: GameStatus.Ended,
              nightReviewAllowedSeats: [1],
              lastNightInfoConfirmed: true,
            },
          }),
        );
        expect(hostHand.getByTestId(TESTIDS.roomReviewOpenButton)).not.toHaveAttribute(
          'aria-disabled',
        );
        await click(hostHand.getByTestId(TESTIDS.shareReviewButton));
        expect(await screen.findByTestId(TESTIDS.shareReviewModal)).toBeInTheDocument();
      } finally {
        detachAlerts();
      }
    },
  );

  it('restores Ended controls while retaining the completed election details', async () => {
    const harness = new RoomScreenTestHarness();
    const detachAlerts = recordAlerts(harness);
    try {
      const mock = createWerewolfRoomMock({
        schemaId: 'seerCheck',
        currentActionRole: 'seer',
        myRole: 'villager',
        mySeat: 0,
        numberOfPlayers: 4,
        isHost: true,
        gameStateOverrides: {
          status: GameStatus.Ended,
          sheriffElection: {
            phase: 'completed',
            decisionSerial: 8,
            registeredSeats: [0, 1],
            withdrawnSeats: [],
            completedRounds: [],
          },
          sheriffElectionResult: { kind: 'elected', sheriffSeat: 0 },
        },
        hookOverrides: { roomStatus: GameStatus.Ended },
      });
      const screen = await mountWerewolfRoom(mock, { viewportWidth: WIDE_VIEWPORT_WIDTH });

      expect(screen.getByTestId(TESTIDS.lastNightInfoButton)).toBeInTheDocument();
      expect(screen.queryByTestId(TESTIDS.sheriffAdvanceButton)).not.toBeInTheDocument();

      await click(screen.getByTestId(TESTIDS.lastNightInfoButton));
      await harness.pressButton('查看');
      await harness.pressButton('知道了');
      act(() =>
        mock.session.publishRoom(boardSnapshot({ ...mock.state, lastNightInfoConfirmed: true }, 2)),
      );
      await click(screen.getByTestId(TESTIDS.shareReviewButton));
      const picker = await screen.findByTestId(TESTIDS.shareReviewModal);
      const playerSeats = within(picker).getAllByRole('checkbox');
      expect(playerSeats).toHaveLength(3);
      const [firstPlayerSeat] = playerSeats;
      if (firstPlayerSeat === undefined) throw new Error('Expected a player seat to authorize');
      await click(firstPlayerSeat);
      await click(within(picker).getByRole('button', { name: '确认' }));
      await waitFor(() =>
        expect(mock.dispatch).toHaveBeenCalledWith(
          {
            type: 'werewolf.review.share',
            gameSequence: mock.state.gameSequence,
            allowedSeats: [1],
          },
          expect.anything(),
        ),
      );
      await waitFor(() =>
        expect(screen.queryByTestId(TESTIDS.shareReviewModal)).not.toBeInTheDocument(),
      );
      // The completed election's details stand in the record cell and open read-only.
      const details = within(screen.getByTestId(TESTIDS.roomActionZoneLookups)).getByTestId(
        TESTIDS.sheriffDetailsButton,
      );
      await click(details);
      expect(await screen.findByTestId(TESTIDS.sheriffElectionDialog)).toBeInTheDocument();
      expect(screen.getByTestId(TESTIDS.sheriffElectionPanel)).toBeInTheDocument();
      expect(screen.queryByTestId(TESTIDS.sheriffCandidateButton(0))).not.toBeInTheDocument();
    } finally {
      detachAlerts();
    }
  });
});
