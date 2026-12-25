/**
 * 对局摘要：座位表上方唯一状态条的内容（入口按狼人杀口径）——最新结算结论或
 * 当前轮次状态一句，附任务轨道；本地选人提示仅供操作者查看。
 */
import type { AvalonViewModel } from '@game-judge/game-engine/games/avalon/public';

import landscape from '@/assets/game-art/avalon.webp';
import ballot from '@/assets/journal/ballot.webp';
import type { RoomBoardStatusModel, RoomTrack } from '@/features/room/model/RoomBoardStatus';
import { TESTIDS } from '@/testids';

import { formatAvalonSeatName } from '../model/avalonSeatName';
import {
  AVALON_END_REASON_COPY,
  formatAvalonQuestLabel,
  resolveAssassinInstruction,
  resolveEndedInstruction,
  resolveLadyInstruction,
  resolveNominateInstruction,
} from './policy/avalonInteractionPolicy';

/** A local confirmation continues the same decision after the seat tap ends picking. */
export function isEarlyStrikeActive(
  view: AvalonViewModel | null,
  picking: boolean,
  confirmation: { readonly mode: 'earlyStrike' | 'accuse' } | null,
) {
  return view?.canEarlyStrike === true && (picking || confirmation?.mode === 'earlyStrike');
}

/** Present the current decision, never the viewer's private ballot. */
export function avalonBrief(
  view: AvalonViewModel,
  message: string | null,
  earlyStrike = false,
  target: number | null = null,
) {
  if (earlyStrike) {
    return {
      context: `${formatAvalonQuestLabel(view.questResults.length + (view.phase === 'lady' ? 0 : 1))} · 提前刺杀`,
      paper: {
        kind: 'brief',
        landscape,
        drawing: 'sword',
        hint: '确认后本局立即结束。刺中梅林坏人胜，刺错好人胜。',
      },
      message:
        target === null ? '请选择刺杀目标' : `确认刺杀 ${formatAvalonSeatName(view, target)}？`,
    } as const;
  }
  if (view.phase === 'lady') {
    const choosing = resolveLadyInstruction(view).kind === 'holderPick';
    return {
      paper: {
        kind: 'brief',
        landscape,
        drawing: 'lake',
        hint: choosing ? '仅你可见好人或坏人阵营' : undefined,
      },
      message: choosing ? '请选择要查验的玩家' : message,
    } as const;
  }
  if (view.phase === 'assassin') {
    const choosing = resolveAssassinInstruction(view).kind === 'assassinPick';
    return {
      context: '三次任务成功 · 刺杀阶段',
      paper: {
        kind: 'brief',
        landscape,
        drawing: 'sword',
        hint: choosing ? '指认正确，坏人获胜；否则好人获胜' : undefined,
      },
      message: choosing ? '请选择要指认为梅林的玩家' : message,
    } as const;
  }
  if (view.phase === 'ended') {
    const { reason, winner } = resolveEndedInstruction(view);
    return {
      paper: {
        kind: 'result',
        landscape,
        verdict: { tone: winner, reason: AVALON_END_REASON_COPY[reason].description },
      },
      message,
    } as const;
  }
  if (view.phase === 'nominate') {
    const { isLeader, requiredSize } = resolveNominateInstruction(view, view.mySeat);
    const hint = !isLeader
      ? `本轮需 ${requiredSize} 人`
      : view.preselectedSeats?.length
        ? '可调整已公开的预选'
        : '预选确认后，全房可见';
    return { paper: { kind: 'brief', landscape, hint }, message } as const;
  }
  if (view.phase === 'vote') {
    const awaitingVote = view.mySeat !== null && view.pendingVoteSeats?.includes(view.mySeat);
    return {
      paper: {
        kind: 'brief',
        landscape,
        illustration: ballot,
        allPending: view.pendingVoteSeats?.length === view.playerCount ? '全员待投' : undefined,
      },
      message: message ?? (awaitingVote ? '请为队伍投票' : null),
    } as const;
  }
  return { paper: { kind: 'plain' }, message } as const;
}

/** 对局摘要状态：进行中阶段附未提交座位行，轨道与最新结论放在同一状态条内。 */
export function buildAvalonBoardStatus({
  latestResult,
  tracks = [],
  pendingSeats = null,
  pendingLabel = '未投票',
  compact,
}: {
  readonly latestResult: string | null;
  readonly tracks?: readonly RoomTrack[];
  /** 未提交的座位（投票/任务进行中）；其余阶段为 null，不渲染第二行。 */
  readonly pendingSeats?: readonly number[] | null;
  readonly pendingLabel?: '未投票' | '未出牌';
  readonly compact: {
    readonly paper?: RoomBoardStatusModel['paper'];
    readonly context: string | null;
    readonly message: string | null;
    readonly progress: RoomBoardStatusModel['progress'];
    readonly isVoting: boolean;
  };
}): RoomBoardStatusModel {
  return {
    ...(compact.paper && { paper: compact.paper }),
    context: compact.context,
    message: compact.message,
    progress: compact.progress,
    pendingSeats:
      pendingSeats === null
        ? null
        : {
            seats: pendingSeats,
            label: pendingLabel,
            testId: TESTIDS.avalonHistorySummaryPendingSeats,
          },
    icon: compact.isVoting ? 'checkbox-outline' : 'time-outline',
    tracks,
    footnote: latestResult,
    testId: TESTIDS.avalonHistorySummary,
  };
}
