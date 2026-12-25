/**
 * 对局记录浮层：任务轨道与按任务分 tab 在前，结论横幅居中，提案与
 * 表决时间线在后；明细只用座位号；暗投不给逐人票；未结算提案只露
 * 进度与本人的一票；否决提案默认收起。
 */

import {
  type AvalonRoundRecordView,
  type AvalonViewModel,
} from '@game-judge/game-engine/games/avalon/public';
import { fireEvent, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { seatSource, seatViewModel } from '@/test-utils/roomSeat';
import { wholeText } from '@/test-utils/wholeText';

import { AvalonHistoryOverlay } from '../AvalonHistoryOverlay';

function historyViewModel(roundHistory: readonly AvalonRoundRecordView[]): AvalonViewModel {
  return {
    phase: 'nominate',
    mySeat: 0,
    myRole: 'loyalServant',
    seats: [0, 1, 2, 3, 4].map((seat) => ({
      seat,
      displayName: `玩家${seat + 1}`,
      isBot: false,
      isLeader: seat === 0,
      role: null,
    })),
    leaderSeat: 1,
    nightStep: null,
    evilPeers: null,
    merlinSees: null,
    percivalSees: null,
    nightConfirmed: false,
    step: null,
    hasViewedRole: true,
    unviewedRoleSeats: [],
    requiredSize: 2,
    preselectedSeats: null,
    proposedSeats: null,
    teamSeats: null,
    myBallot: null,
    pendingVoteSeats: null,
    pendingPlaySeats: null,
    ballots: null,
    voteCounts: null,
    myPlay: null,
    questResults: ['success'],
    questHistory: [],
    roundHistory,
    lady: null,
    ladyCheckResult: null,
    ladyHistory: [],
    isAssassin: false,
    canEarlyStrike: false,
    accusedSeat: null,
    winner: null,
    endReason: null,
    rejectStreak: 0,
    vetoLimit: 5,
    voteMode: 'public',
    playerCount: 5,
    lastVoteResult: null,
  };
}

const settledRound: AvalonRoundRecordView = {
  round: 1,
  proposals: [
    {
      leaderSeat: 0,
      teamSeats: [0, 1],
      ballots: { 0: 'approve', 1: 'reject', 2: 'reject', 3: 'reject', 4: 'approve' },
      approveCount: 2,
      rejectCount: 3,
      abstainCount: 0,
      approved: false,
      automatic: false,
    },
    {
      leaderSeat: 1,
      teamSeats: [1, 2],
      ballots: { 0: 'approve', 1: 'approve', 2: 'approve', 3: 'reject', 4: 'approve' },
      approveCount: 4,
      rejectCount: 1,
      abstainCount: 0,
      approved: true,
      automatic: false,
    },
  ],
  quest: { result: 'success', successCount: 2, failCount: 0 },
  vetoEnded: false,
  questProgress: null,
  currentProposal: null,
};

const openRound: AvalonRoundRecordView = {
  round: 2,
  proposals: [],
  quest: null,
  vetoEnded: false,
  questProgress: null,
  currentProposal: {
    leaderSeat: 2,
    teamSeats: [2, 3],
    castCount: 2,
    totalCount: 5,
    pendingSeats: [0, 1, 4],
    myBallot: 'approve',
  },
};

function renderOverlay(
  roundHistory: readonly AvalonRoundRecordView[],
  overrides: Partial<AvalonViewModel> = {},
) {
  return render(
    <AvalonHistoryOverlay
      seatSource={seatSource([0, 1, 2, 3, 4].map((seat) => seatViewModel(seat)))}
      open
      onExitComplete={() => undefined}
      viewModel={{ ...historyViewModel(roundHistory), ...overrides }}
      onClose={() => undefined}
    />,
  );
}

describe('AvalonHistoryOverlay', () => {
  it('defaults to the latest round and switches rounds by tab', async () => {
    const { getByTestId, queryByTestId } = renderOverlay([settledRound, openRound]);
    expect(getByTestId('avalon-history-round-2')).toBeTruthy();
    expect(queryByTestId('avalon-history-round-1')).toBeNull();
    expect(getByTestId('avalon-history-track-round-1')).toHaveAttribute(
      'aria-label',
      '任务一，成功',
    );
    expect(getByTestId('avalon-history-track-round-2')).toHaveAttribute(
      'aria-label',
      '任务二，进行中',
    );
    expect(getByTestId('avalon-history-track-round-5')).toHaveAttribute(
      'aria-label',
      '任务五，未开始',
    );
    await userEvent.click(getByTestId('avalon-history-tab-1'));
    expect(getByTestId('avalon-history-round-1')).toBeTruthy();
    expect(queryByTestId('avalon-history-round-2')).toBeNull();
  });

  it('renders the settled quest banner, adopted card, and collapsed rejected proposal', () => {
    const { getByTestId, getByText, queryByText } = renderOverlay([settledRound]);
    expect(getByText('任务一 · 成功')).toBeTruthy();
    expect(getByText('只公开总数，不公开出牌人')).toBeTruthy();
    expect(getByText('2 张成功牌，0 张失败牌')).toBeTruthy();
    expect(queryByText(/成功票|失败票/)).toBeNull();

    const adopted = within(getByTestId('avalon-history-proposal-1-2'));
    expect(adopted.getByText('通过')).toBeTruthy();
    expect(adopted.getByText('赞成 4')).toBeTruthy();
    expect(adopted.getByText('反对 1')).toBeTruthy();
    expect(adopted.getAllByRole('img', { name: '头像' })).toHaveLength(5);
    expect(adopted.getByLabelText('1号，赞成')).toBeTruthy();
    expect(adopted.getByLabelText('2号，赞成')).toBeTruthy();
    expect(adopted.getByLabelText('3号，赞成')).toBeTruthy();
    expect(adopted.getByLabelText('4号，反对')).toBeTruthy();
    expect(adopted.getByLabelText('5号，赞成')).toBeTruthy();

    const rejected = within(getByTestId('avalon-history-proposal-1-1'));
    expect(rejected.getByText('否决')).toBeTruthy();
    expect(rejected.getByText('赞成 2')).toBeTruthy();
    expect(rejected.getByText('反对 3')).toBeTruthy();
    // The ballots fold behind the summary (native details: in the DOM, shown once open).
    const rejectedHead = getByTestId('avalon-history-proposal-1-1-toggle');
    expect(rejectedHead.parentElement).not.toHaveAttribute('open');
    fireEvent.click(rejectedHead);
    expect(rejectedHead.parentElement).toHaveAttribute('open');
    const adoptedHead = getByTestId('avalon-history-proposal-1-2-toggle');
    expect(adoptedHead.parentElement).toHaveAttribute('open');
    fireEvent.click(adoptedHead);
    expect(adoptedHead.parentElement).not.toHaveAttribute('open');
    expect(rejectedHead.parentElement).toHaveAttribute('open');
    expect(rejected.getByLabelText('1号，赞成')).toBeTruthy();
    expect(rejected.getByLabelText('2号，反对')).toBeTruthy();
    expect(rejected.getByLabelText('3号，反对')).toBeTruthy();
    expect(rejected.getByLabelText('4号，反对')).toBeTruthy();
    expect(rejected.getByLabelText('5号，赞成')).toBeTruthy();

    // 只用座位号：玩家名不出现在记录里。
    expect(queryByText(/玩家/)).toBeNull();
  });

  it('labels the track node and quest cards of a failed quest', () => {
    const failedRound: AvalonRoundRecordView = {
      round: 1,
      proposals: [settledRound.proposals[1]!],
      quest: { result: 'fail', successCount: 1, failCount: 1 },
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByText, getByTestId } = renderOverlay([failedRound]);
    expect(getByTestId('avalon-history-track-round-1')).toHaveAttribute(
      'aria-label',
      '任务一，失败',
    );
    expect(getByText('1 张成功牌，1 张失败牌')).toBeTruthy();
  });

  it('keeps the leader out of the team row when the leader is not a team member', () => {
    const leaderOutsideTeamRound: AvalonRoundRecordView = {
      round: 1,
      proposals: [
        {
          leaderSeat: 2,
          teamSeats: [1, 4],
          ballots: { 0: 'approve', 1: 'approve', 2: 'approve', 3: 'approve', 4: 'approve' },
          approveCount: 5,
          rejectCount: 0,
          abstainCount: 0,
          approved: true,
          automatic: false,
        },
      ],
      quest: { result: 'success', successCount: 2, failCount: 0 },
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByTestId } = renderOverlay([leaderOutsideTeamRound]);
    const proposal = within(getByTestId('avalon-history-proposal-1-1'));
    const team = within(getByTestId('avalon-history-proposal-1-1-team'));
    expect(proposal.getByTestId('avalon-history-proposal-1-1-leader-seat-3')).toBeTruthy();
    expect(team.getByTestId('avalon-history-proposal-1-1-team-seat-2')).toBeTruthy();
    expect(team.getByTestId('avalon-history-proposal-1-1-team-seat-5')).toBeTruthy();
    expect(team.queryByTestId('avalon-history-proposal-1-1-team-seat-3')).toBeNull();
  });

  it('includes the leader in the team row only as a member when the leader is on the team', () => {
    const { getByTestId } = renderOverlay([settledRound]);
    const adopted = within(getByTestId('avalon-history-proposal-1-2'));
    const team = within(getByTestId('avalon-history-proposal-1-2-team'));
    expect(adopted.getByTestId('avalon-history-proposal-1-2-leader-seat-2')).toBeTruthy();
    expect(team.getByTestId('avalon-history-proposal-1-2-team-seat-2')).toBeTruthy();
    expect(team.getByTestId('avalon-history-proposal-1-2-team-seat-3')).toBeTruthy();
    expect(team.queryByTestId('avalon-history-proposal-1-2-team-seat-1')).toBeNull();
  });

  it('keeps per-seat ballots hidden in secret mode', () => {
    const secretRound: AvalonRoundRecordView = {
      ...settledRound,
      proposals: settledRound.proposals.map((proposal) => ({ ...proposal, ballots: null })),
    };
    const { getAllByText, queryByLabelText, queryByTestId } = renderOverlay([secretRound]);
    // 被采用卡与被否决行都直接给静态说明；暗投被否决行没有“展开逐人票”切换。
    expect(getAllByText('暗投模式不公布逐人票')).toHaveLength(2);
    expect(queryByTestId('avalon-history-proposal-1-1-toggle')).toBeNull();
    expect(queryByTestId('avalon-history-proposal-1-2-toggle')).toBeNull();
    expect(queryByLabelText('1号，赞成')).toBeNull();
    expect(queryByLabelText('2号，反对')).toBeNull();
  });

  it('never presents a ballot or invented tally for automatic approval', () => {
    const { getByTestId } = renderOverlay([
      {
        ...settledRound,
        proposals: [{ ...settledRound.proposals[1]!, automatic: true, ballots: null }],
      },
    ]);
    const entry = within(getByTestId('avalon-history-proposal-1-1'));
    expect(entry.getByText('自动通过')).toBeTruthy();
    expect(entry.queryByText(/赞成|反对|暗投/)).toBeNull();
    expect(entry.queryByTestId('avalon-history-proposal-1-1-toggle')).toBeNull();
  });

  it('shows only progress and the viewer ballot for the open proposal', () => {
    const { getByText, queryByTestId, queryByText } = renderOverlay([openRound]);
    expect(getByText('任务二 · 组队投票中')).toBeTruthy();
    expect(getByText('第1次提案 · 进行中（已投 2/5）')).toBeTruthy();
    expect(getByText(wholeText('未投票：1号 2号 5号'))).toBeTruthy();
    expect(getByText('你投了：赞成')).toBeTruthy();
    expect(queryByTestId('avalon-history-current-proposal-2-team')).toBeNull();
    expect(queryByText(/第1次提案 · 组队者/)).toBeNull();
    expect(queryByText(/1号，赞成/)).toBeNull();
  });

  it('renders quest progress while the quest is open', () => {
    const questRound: AvalonRoundRecordView = {
      round: 1,
      proposals: [settledRound.proposals[1]!],
      quest: null,
      vetoEnded: false,
      questProgress: { playedCount: 1, teamSize: 2, pendingSeats: [1] },
      currentProposal: null,
    };
    const { getAllByTestId, getByText } = renderOverlay([questRound]);
    expect(getByText('任务一 · 任务执行中')).toBeTruthy();
    expect(getByText('已出牌 1/2')).toBeTruthy();
    expect(getByText(wholeText('未出牌：2号'))).toBeTruthy();
    expect(getAllByTestId('avalon-history-proposal-1-1-team')).toHaveLength(1);
    const team = within(getAllByTestId('avalon-history-proposal-1-1-team')[0]!);
    expect(team.getByTestId('avalon-history-proposal-1-1-team-seat-2')).toBeTruthy();
    expect(team.getByTestId('avalon-history-proposal-1-1-team-seat-3')).toBeTruthy();
  });

  it('renders the veto-ended closing banner without a quest', () => {
    const vetoRound: AvalonRoundRecordView = {
      round: 1,
      proposals: [
        settledRound.proposals[0]!,
        settledRound.proposals[0]!,
        settledRound.proposals[0]!,
        settledRound.proposals[0]!,
        settledRound.proposals[0]!,
      ],
      quest: null,
      vetoEnded: true,
      questProgress: null,
      currentProposal: null,
    };
    const { getByTestId, getByText } = renderOverlay([vetoRound]);
    expect(getByText('组队失败')).toBeTruthy();
    expect(getByText('5 次否决达上限，本轮无任务')).toBeTruthy();
    for (let index = 1; index <= 5; index += 1) {
      expect(getByTestId(`avalon-history-proposal-1-${index}`)).toBeTruthy();
      // Every rejected proposal's ballots stay folded.
      expect(
        getByTestId(`avalon-history-proposal-1-${index}-toggle`).parentElement,
      ).not.toHaveAttribute('open');
    }
  });

  it('renders an empty state before any round starts', () => {
    const { getByText } = renderOverlay([]);
    expect(getByText('暂无对局记录。')).toBeTruthy();
  });

  it('marks a settled round whose settlement ended the game as lake-skipped', () => {
    // 三胜 / 三败在该轮结算后即终局，湖仙未轮到：不能写成“提前刺杀打断”。
    const settledRound2: AvalonRoundRecordView = {
      ...settledRound,
      round: 2,
    };
    const { getByText, queryByText } = renderOverlay([settledRound, settledRound2], {
      phase: 'ended',
      questResults: ['success', 'success'],
    });
    expect(getByText('未发生（本轮结算后即终局，湖仙未进行）')).toBeTruthy();
    expect(queryByText('未发生（提前刺杀打断）')).toBeNull();
  });

  it('keeps the config and team sizes available after the record', () => {
    const { getByText, getByRole } = renderOverlay([settledRound], { voteMode: 'secret' });
    expect(getByText('投票暗投 · 最多组队 5 次')).toBeVisible();
    expect(getByRole('list', { name: '任务人数' })).toHaveTextContent(
      '第1轮2人第2轮3人第3轮2人第4轮3人第5轮3人',
    );
  });

  it('marks an ended interrupted round as unfinished, not in progress', () => {
    const interruptedRound: AvalonRoundRecordView = {
      round: 3,
      proposals: [settledRound.proposals[0]!],
      quest: null,
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByTestId, getByText } = renderOverlay([settledRound, interruptedRound], {
      phase: 'ended',
      questResults: ['success'],
    });
    expect(getByText('任务三 · 未完成')).toBeTruthy();
    expect(getByText('提前刺杀打断，无结算结果')).toBeTruthy();
    expect(getByTestId('avalon-history-track-round-3')).toHaveAttribute(
      'aria-label',
      '任务三，未完成',
    );
    expect(getByTestId('avalon-history-track-round-5')).toHaveAttribute(
      'aria-label',
      '任务五，未开始（提前结束）',
    );
  });

  it('shows the completed lake check as holder-checked-whom, without the result', () => {
    const lakeRound: AvalonRoundRecordView = {
      round: 2,
      proposals: [settledRound.proposals[1]!],
      quest: { result: 'success', successCount: 3, failCount: 0 },
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByTestId, getByText, queryByText } = renderOverlay([settledRound, lakeRound], {
      ladyHistory: [{ afterRound: 2, holderSeat: 1, targetSeat: 3 }],
      questResults: ['success', 'success'],
    });
    const lake = within(getByTestId('avalon-history-round-lake-2'));
    const diagram = lake.getByRole('group', { name: '2 号查验了 4 号' });
    expect(diagram).toHaveTextContent(/玩家2原持有人.*查验并移交.*玩家4新持有人/);
    expect(getByText('查验结果仅当时的持有人可见')).toBeVisible();
    expect(queryByText(/好人|坏人/)).toBeNull();
  });

  it('shows only the holder for an in-progress lake check', () => {
    const lakeRound: AvalonRoundRecordView = {
      round: 2,
      proposals: [settledRound.proposals[1]!],
      quest: { result: 'success', successCount: 3, failCount: 0 },
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByText, queryByText } = renderOverlay([settledRound, lakeRound], {
      lady: {
        holderSeat: 0,
        examinedSeats: [1],
        targetSeat: 3,
        canCheck: false,
        needsAcknowledge: false,
      },
      questResults: ['success', 'success'],
    });
    expect(getByText('1 号查验进行中')).toBeTruthy();
    // 进行中不写被选目标：token 尚未移交，目标尚未公开。
    expect(queryByText('新持有人')).toBeNull();
    expect(queryByText('玩家4')).toBeNull();
  });

  it('marks an ended unoccurred lake check as not happened', () => {
    const interruptedRound: AvalonRoundRecordView = {
      round: 3,
      proposals: [settledRound.proposals[0]!],
      quest: null,
      vetoEnded: false,
      questProgress: null,
      currentProposal: null,
    };
    const { getByText } = renderOverlay([settledRound, interruptedRound], {
      phase: 'ended',
      questResults: ['success'],
    });
    expect(getByText('未发生（提前刺杀打断）')).toBeTruthy();
  });
});
