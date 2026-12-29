/**
 * 阿瓦隆对局记录口径：对局记录浮层（AvalonRecord* 共享件）、房间摘要与
 * 本局复盘文档读同一份文案，不各写一份——投票模式、任务人数、任务结论
 * 与牌面、提案票数、终局时没有任务结论的轮（否决终局 / 被提前刺杀打断）、
 * 湖仙查验句与未发生原因。
 */

import {
  AVALON_QUEST_ROUNDS,
  type AvalonLadyCheckRecordView,
  type AvalonPlay,
  type AvalonProposalRecordView,
  type AvalonQuestRecord,
  type AvalonRoundRecordView,
  type AvalonViewModel,
  type AvalonVoteMode,
} from '@game-judge/game-engine/games/avalon/public';

import eye from '@/assets/journal/eye.webp';
import lock from '@/assets/journal/lock.webp';
import shield from '@/assets/journal/shield.webp';
import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';
import type {
  ReviewDecision,
  ReviewParticipant,
  ReviewTrailItem,
  ReviewTransfer,
} from '@/features/room/review/types';
import { formatChineseNumeral } from '@/utils/formatChineseNumeral';

import {
  avalonVoteApproveImage,
  avalonVoteFailImage,
  avalonVoteRejectImage,
  avalonVoteSuccessImage,
} from '../assets/avalonVoteImages';
import { formatAvalonQuestLabel } from './policy/avalonInteractionPolicy';

/** 组队投票模式：公投 / 暗投。 */
/** Automatic and secret decisions have no public ballot grid. */
export function avalonPublicBallots(
  proposal: AvalonProposalRecordView,
  avatarForSeat: (seat: number) => RoomRankingAvatar,
) {
  if (proposal.automatic || proposal.ballots === null) return undefined;
  return Object.entries(proposal.ballots).map(([key, vote]) => {
    const seat = Number(key);
    const approved = vote === 'approve';
    return {
      seat,
      avatar: avatarForSeat(seat),
      approved,
      image: approved ? avalonVoteApproveImage : avalonVoteRejectImage,
    };
  });
}

export function formatAvalonVoteMode(voteMode: AvalonVoteMode): string {
  return voteMode === 'public' ? '公投' : '暗投';
}

/** 任务结论：成功 / 失败。 */
export const AVALON_QUEST_RESULT_LABELS: Readonly<Record<AvalonQuestRecord['result'], string>> = {
  success: '成功',
  fail: '失败',
};

/** 任务牌面：成功牌 / 失败牌（只有张数，出牌人永不揭晓）。 */
export const AVALON_QUEST_CARD_LABELS: Readonly<Record<AvalonPlay, string>> = {
  success: '成功牌',
  fail: '失败牌',
};

/** The live record never infers sides. Only the ended projection supplies revealed roles. */
export function avalonDecision(
  proposal: AvalonProposalRecordView,
  participant: (seat: number) => ReviewParticipant,
): ReviewDecision {
  return {
    author: participant(proposal.leaderSeat),
    label: '队长',
    members: proposal.teamSeats.map(participant),
    result: {
      text: proposal.automatic ? '自动通过' : proposal.approved ? '通过' : '否决',
      tone: proposal.approved ? 'good' : 'evil',
    },
    counts: proposal.automatic
      ? []
      : [
          { text: `赞成 ${proposal.approveCount}`, illustration: avalonVoteApproveImage },
          { text: `反对 ${proposal.rejectCount}`, illustration: avalonVoteRejectImage },
          ...(proposal.abstainCount > 0 ? [{ text: `弃权 ${proposal.abstainCount}` }] : []),
        ],
  };
}

/** 否决终局轮的结论：组队失败。 */
export const AVALON_VETO_ENDED_LABEL = '组队失败';

/** 否决终局轮的说明「N 次否决达上限，本轮无任务」。 */
export function formatAvalonVetoEndedNote(proposalCount: number): string {
  return `${proposalCount} 次否决达上限，本轮无任务`;
}

/** 终局时仍未结算的轮：未完成（被打断，不是进行中）。 */
export const AVALON_INTERRUPTED_LABEL = '未完成';

/** 未完成轮的说明：否决终局另有结论，走到这里的只能是提前刺杀。 */
export const AVALON_INTERRUPTED_NOTE = '提前刺杀打断，无结算结果';

export function avalonRecordTrail(
  view: Pick<AvalonViewModel, 'roundHistory' | 'questResults' | 'phase'>,
): readonly ReviewTrailItem[] {
  const ended = view.phase === 'ended';
  return AVALON_QUEST_ROUNDS.map((round) => {
    const label = formatAvalonQuestLabel(round);
    const record = view.roundHistory.find((candidate) => candidate.round === round);
    const result = record?.quest?.result ?? view.questResults[round - 1];
    if (result === 'success' || result === 'fail' || record?.vetoEnded) {
      const success = result === 'success';
      return {
        label,
        status: success ? AVALON_QUEST_RESULT_LABELS.success : AVALON_QUEST_RESULT_LABELS.fail,
        illustration: success ? avalonVoteSuccessImage : avalonVoteFailImage,
        marker: '',
      };
    }
    const status = record
      ? ended
        ? AVALON_INTERRUPTED_LABEL
        : '进行中'
      : ended
        ? '未开始（提前结束）'
        : '未开始';
    return { label, status, illustration: null, marker: record ? (ended ? '止' : '…') : '—' };
  });
}

/** Only the final report supplies a faction. Never infer it from seats in the history overlay. */
export function avalonLadyTransfer(
  check: AvalonLadyCheckRecordView,
  seats: AvalonViewModel['seats'],
  avatarForSeat: (seat: number) => RoomRankingAvatar,
  faction: string | null,
): ReviewTransfer {
  function player(seat: number, label: string) {
    const entry = seats.find((item) => item.seat === seat);
    if (!entry) throw new Error(`[FAIL-FAST] Missing Avalon lady participant at seat ${seat}`);
    return { seat, name: entry.displayName, avatar: avatarForSeat(seat), label };
  }
  const action = `${check.holderSeat + 1} 号查验了 ${check.targetSeat + 1} 号`;
  return {
    heading: '湖仙查验',
    timing: `第${formatChineseNumeral(check.afterRound)}轮后`,
    from: player(check.holderSeat, '原持有人'),
    to: player(check.targetSeat, '新持有人'),
    illustration: eye,
    action: '查验并移交',
    summary: faction === null ? action : `${action}（${faction}）`,
    footer:
      faction === null
        ? { illustration: lock, label: '查验结果仅当时的持有人可见', result: null }
        : { illustration: shield, label: '查验结果', result: `${faction}阵营` },
  };
}

/**
 * 终局时未发生的湖仙查验「未发生（原因）」，原因按该轮记录推导：没有
 * 记录（任务未开始）/ 否决达上限终局 / 本轮结算后即终局（湖仙未轮到）/
 * 未结算轮被提前刺杀打断。未 acknowledge 即终局的查验不进公开历史，
 * 同按未发生处理，不写成已完成。
 */
export function formatAvalonLadySkipped(record: AvalonRoundRecordView | undefined): string {
  const reason =
    record === undefined
      ? '任务未开始'
      : record.vetoEnded
        ? '否决达上限终局'
        : record.quest !== null
          ? '本轮结算后即终局，湖仙未进行'
          : '提前刺杀打断';
  return `未发生（${reason}）`;
}
