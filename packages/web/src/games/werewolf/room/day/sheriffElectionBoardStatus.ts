/** Compact, privacy-safe sheriff-election status for the room's one status bar. */
import type { SheriffElectionResult } from '@game-judge/game-engine/games/werewolf/public';
import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';

import {
  boardRevealProgress,
  type RoomBoardStatusModel,
} from '@/features/room/model/RoomBoardStatus';
import { getSheriffWaitingMessage } from '@/games/werewolf/room/day/sheriffElectionPlayerActions';
import type { SheriffElectionPanelModel } from '@/games/werewolf/room/day/useSheriffElection';
import { SHERIFF_COMPLETED_LABEL } from '@/games/werewolf/werewolfPhaseLabels';
import { TESTIDS } from '@/testids';

function getResultSummary(result: SheriffElectionResult): string {
  return result.kind === 'elected' ? `${formatSeat(result.sheriffSeat)} 当选警长` : '本局没有警长';
}

export function getHudSummary(model: SheriffElectionPanelModel, isHost = false): string {
  const { view } = model;
  if (view.finalResult !== null) return getResultSummary(view.finalResult);
  if (view.speakingInstruction !== null) return `发言顺序：${view.speakingInstruction}`;
  if (view.voteProgress !== null) return '投票中';
  if (view.phase === 'registration') {
    if (view.canCancelRegistration) return '你已报名，可在底部撤回报名';
    if (isHost) return '请结束报名';
    if (view.canRegister) return '可在底部报名上警';
    return '等待房主结束报名';
  }
  if (view.candidateRecords !== null) {
    return `${view.candidateRecords.activeCandidateSeats.length} 位候选人留在警上`;
  }
  return view.phaseDescription;
}

/** The sheriff election as the room's one status bar, shown in the day and kept at the end. */
export function buildSheriffElectionBoardStatus(
  model: SheriffElectionPanelModel,
  isHost: boolean,
  voteDialogOpen = false,
): RoomBoardStatusModel {
  const { view } = model;
  const progress = view.voteProgress;
  const isVoting = progress !== null && progress.submittedCount < progress.eligibleCount;
  const heading = view.phase === 'completed' ? SHERIFF_COMPLETED_LABEL : '白天 · 警长竞选';
  const phase =
    view.finalResult !== null
      ? getResultSummary(view.finalResult)
      : view.phase === 'registration'
        ? getSheriffWaitingMessage(model)
        : view.phaseTitle;
  return {
    ...(isVoting && { contextHeading: heading }),
    context: isVoting ? `${phase}中` : `${heading} · ${phase}`,
    contextTestId: TESTIDS.sheriffElectionHudPhase,
    message: view.finalResult !== null || progress !== null ? null : getHudSummary(model, isHost),
    progress:
      progress === null
        ? null
        : boardRevealProgress(
            {
              label: '已投',
              current: progress.submittedCount,
              total: progress.eligibleCount,
              unit: '票',
            },
            model.deadlineAt,
            voteDialogOpen && view.canVote,
          ),
    pendingSeats: isVoting
      ? {
          seats: progress.pendingSeats,
          kind: 'vote',
          eligibleCount: progress.eligibleCount,
          testId: TESTIDS.sheriffHudPendingSeats,
        }
      : null,
    icon: isVoting ? 'checkbox-outline' : 'time-outline',
    tracks: [],
    footnote: null,
    testId: TESTIDS.sheriffElectionHud,
  };
}
