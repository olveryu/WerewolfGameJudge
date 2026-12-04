import {
  AVALON_QUEST_ROUNDS,
  type AvalonViewModel,
  getAvalonFailsNeeded,
  getAvalonQuestSize,
  isAvalonPlayerCount,
} from '@game-judge/game-engine/games/avalon/public';

import type { RoomTrack, RoomTrackCellState } from '@/features/room/model/RoomBoardStatus';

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

/** Public mission progress and current proposal attempts, as tracks for the room's status bar. */
export function buildAvalonRoomTracks(view: AvalonViewModel): readonly RoomTrack[] {
  if (!isAvalonPlayerCount(view.playerCount)) {
    throw new Error(`Unsupported Avalon player count: ${view.playerCount}`);
  }
  const playerCount = view.playerCount;
  const proposing =
    view.phase === 'nominate' || view.phase === 'vote' || view.phase === 'voteResult';
  const currentRound =
    proposing || view.phase === 'quest' ? view.questResults.length + 1 : undefined;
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
  const questTrack: RoomTrack = {
    key: 'quests',
    layout: 'cells',
    heading: '任务轨道',
    accessibleLabel: '任务轨道',
    cells: AVALON_QUEST_ROUNDS.map((round) => {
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
      const size = getAvalonQuestSize(playerCount, round);
      const needsTwoFails = getAvalonFailsNeeded(playerCount, round) === 2;
      return {
        key: String(round),
        state,
        value: String(size),
        caption: needsTwoFails ? '需2败' : null,
        accessibleLabel: `任务${round}，${size}人，${needsTwoFails ? '需2张失败牌，' : ''}${QUEST_OUTCOME[state]}`,
        detail: null,
      };
    }),
  };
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
    heading: '组队次数',
    accessibleLabel: '组队次数',
    summary:
      shownAttempt === 0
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
  return [questTrack, attemptTrack];
}
