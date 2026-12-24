/**
 * 对局摘要条的阶段语境（「任务二 · 第1次提案」「本局结束」等）：纯公开信息，
 * 与 createAvalonCurrentStatus 拼成摘要条首行。
 */
import type { AvalonPhaseKind, AvalonState } from '@game-judge/game-engine/games/avalon/public';

import { formatAvalonQuestLabel } from './policy/avalonInteractionPolicy';

export const AVALON_PHASE_LABELS: Readonly<Record<AvalonPhaseKind, string>> = {
  lobby: '待开局',
  viewing: '已发牌',
  night: '夜晚',
  nominate: '组队进行中',
  vote: '提案投票中',
  voteResult: '投票结果确认中',
  quest: '任务执行中',
  questResult: '任务结果确认中',
  lady: '湖中仙女查验中',
  assassin: '刺杀阶段',
  ended: '本局结束',
};

export function createAvalonStatusContext(state: AvalonState): string | null {
  const phase = state.phase;
  switch (phase.kind) {
    case 'nominate':
    case 'vote': {
      const proposals =
        state.roundHistory.find((record) => record.round === phase.round)?.proposals.length ?? 0;
      return `${formatAvalonQuestLabel(phase.round)} · 第${Math.min(proposals + 1, state.config.vetoLimit)}次提案`;
    }
    case 'voteResult':
    case 'quest':
    case 'questResult':
      return formatAvalonQuestLabel(phase.round);
    case 'lady':
      return formatAvalonQuestLabel(phase.afterRound);
    case 'ended':
      return AVALON_PHASE_LABELS.ended;
    case 'lobby':
    case 'viewing':
    case 'night':
    case 'assassin':
      return null;
  }
}
