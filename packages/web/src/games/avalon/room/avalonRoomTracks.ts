import {
  type AvalonViewModel,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import {
  publicSeatPortrait,
  type RoomTrack,
  type RoomTrackCellState,
} from '@/features/room/model/RoomBoardStatus';
import type { RoomSeatDataSource } from '@/features/room/model/RoomSeatDataSource';
import { formatChineseNumeral } from '@/utils/formatChineseNumeral';

import { avalonVoteFailImage, avalonVoteSuccessImage } from '../assets/avalonVoteImages';
import {
  avalonQuestPlan,
  LADY_CHECK,
  LADY_TRANSFER,
  QUEST_PLAY,
  questFailureText,
} from '../questPlan';

const QUEST_OUTCOME: Record<RoomTrackCellState, string> = {
  success: '成功',
  fail: '失败',
  current: '进行中',
  upcoming: '未开始',
};

const ATTEMPT_OUTCOME: Record<RoomTrackCellState, string> = {
  success: '已通过',
  fail: '已否决',
  current: '当前',
  upcoming: '未到',
};

function teamLineup(
  view: AvalonViewModel,
  source: RoomSeatDataSource,
  requiredSize: number,
): RoomTrack {
  const { leaderSeat } = view;
  const nominating = view.phase === 'nominate';
  const seats = nominating
    ? view.preselectedSeats
    : view.phase === 'quest'
      ? view.teamSeats
      : view.proposedSeats;
  if (
    leaderSeat === null ||
    seats === null ||
    ((!nominating || seats.length !== 0) && seats.length !== requiredSize) ||
    new Set(seats).size !== seats.length ||
    seats.some((seat) => !Number.isInteger(seat) || seat < 0 || seat >= view.playerCount)
  ) {
    throw new Error('[FAIL-FAST] Invalid public Avalon lineup');
  }
  const heading = `${leaderSeat + 1} 号队长`;
  const labels = seats.map((seat) => String(seat + 1));
  const positionsLabel = nominating
    ? labels.length === 0
      ? '待选队员'
      : '预选队伍'
    : view.phase === 'quest'
      ? '本轮队员'
      : '提案队伍';
  return {
    key: 'lineup',
    layout: 'lineup',
    illustration: null,
    positionsLabel,
    leader: publicSeatPortrait(source, leaderSeat),
    heading,
    accessibleLabel: `${heading} · ${requiredSize} 人，${positionsLabel}${labels.length === 0 ? '' : ` ${labels.join('、')} 号`}`,
    positions: Array.from({ length: requiredSize }, (_, index) => ({
      key: String(index),
      label: labels[index] ?? null,
    })),
  };
}

/** Public lineup, mission progress and current proposal attempts for the room's status bar. */
export function buildAvalonRoomTracks(
  view: AvalonViewModel,
  source: RoomSeatDataSource,
  earlyStrike = false,
): readonly RoomTrack[] {
  if (!isAvalonPlayerCount(view.playerCount)) {
    throw new Error(`Unsupported Avalon player count: ${view.playerCount}`);
  }
  const playerCount = view.playerCount;
  const proposing =
    view.phase === 'nominate' || view.phase === 'vote' || view.phase === 'voteResult';
  const showTeam = proposing || view.phase === 'quest';
  const currentRound = showTeam ? view.questResults.length + 1 : undefined;
  const activeRecord = proposing
    ? view.roundHistory.find((record) => record.round === currentRound)
    : view.roundHistory.at(-1);
  const approvedAttempt = activeRecord?.proposals.findIndex((proposal) => proposal.approved);
  const currentAttempt =
    proposing && !(view.phase === 'voteResult' && view.lastVoteResult?.approved === false)
      ? view.rejectStreak + 1
      : null;
  const rejectionCount =
    activeRecord?.proposals.filter((proposal) => !proposal.approved).length ?? 0;
  const rejected =
    currentAttempt === view.vetoLimit ||
    (approvedAttempt !== undefined && approvedAttempt >= view.vetoLimit - 1)
      ? Math.min(rejectionCount, view.vetoLimit - 1)
      : rejectionCount;
  const { rounds } = avalonQuestPlan(playerCount);
  const questTrack: RoomTrack = {
    key: 'quests',
    layout: 'cells',
    settlement: 'outcome',
    heading: showTeam ? '任务轨迹' : '任务轨道',
    accessibleLabel: '任务轨道',
    cells: rounds.map(({ round, size, fails, ladyCheck }) => {
      // State source: view.questResults (engine public view); the round is the board position.
      const result = view.questResults[round - 1];
      const state: RoomTrackCellState =
        result === 'success'
          ? 'success'
          : result === 'fail'
            ? 'fail'
            : round === currentRound
              ? 'current'
              : 'upcoming';
      return {
        key: String(round),
        state,
        ...(result === 'success' && { illustration: avalonVoteSuccessImage }),
        ...(result === 'fail' && { illustration: avalonVoteFailImage }),
        value: String(size),
        caption: missionCaption(state, round, fails),
        accessibleLabel: `任务${round}，${size}人，需${fails}张失败牌，${QUEST_OUTCOME[state]}`,
        detail: {
          title: `第 ${round} 轮任务 · ${size} 人`,
          focus: questFailureText(fails),
          instructions: [
            QUEST_PLAY,
            `失败牌少于 ${fails} 张，任务成功。只公布票数，不公布谁出了哪张牌。`,
          ],
          aside: ladyCheck
            ? `本轮后若还要继续做任务，先使用湖中仙女。${LADY_CHECK}${LADY_TRANSFER}`
            : null,
        },
      };
    }),
  };
  if (earlyStrike || view.phase === 'ended' || view.phase === 'lady' || view.phase === 'assassin')
    return [questTrack];
  const attempts = Array.from({ length: view.vetoLimit }, (_, index) => {
    const attempt = index + 1;
    const state: RoomTrackCellState =
      attempt <= rejected
        ? 'fail'
        : approvedAttempt !== undefined &&
            approvedAttempt >= 0 &&
            attempt === Math.min(approvedAttempt + 1, view.vetoLimit)
          ? 'success'
          : attempt === currentAttempt
            ? 'current'
            : 'upcoming';
    return { attempt, state };
  });
  // The attempt the summary names: the one in play, else the approved one, else the last rejected.
  const shownAttempt =
    attempts.find(({ state }) => state === 'current' || state === 'success')?.attempt ?? rejected;
  const attemptTrack: RoomTrack = {
    key: 'attempts',
    layout: 'dots',
    heading: showTeam ? '每格为所需人数' : '组队次数',
    accessibleLabel: '组队次数',
    summary:
      shownAttempt === 0 || showTeam
        ? `第 ${view.vetoLimit} 次自动通过`
        : `第 ${shownAttempt} / ${view.vetoLimit} 次 · 第 ${view.vetoLimit} 次自动通过`,
    dots: attempts.map(({ attempt, state }) => ({
      key: String(attempt),
      state,
      accessibleLabel: `第${attempt}次组队，${ATTEMPT_OUTCOME[state]}${
        attempt === view.vetoLimit ? '，自动通过' : ''
      }`,
    })),
  };
  if (!showTeam) return [questTrack, attemptTrack];
  const requiredSize =
    view.phase === 'nominate' ? view.requiredSize : rounds[view.questResults.length]?.size;
  if (requiredSize == null) throw new Error('[FAIL-FAST] Missing Avalon team size');
  return [teamLineup(view, source, requiredSize), questTrack, attemptTrack];
}

function missionCaption(state: RoomTrackCellState, round: number, fails: number) {
  const label = state === 'current' ? '本轮' : `任务${formatChineseNumeral(round)}`;
  return fails > 1 ? `${label}·需${fails}败` : label;
}
