/**
 * 对局摘要条的阶段语境（「任务二 · 第1次提案」「本局结束」等）：纯公开信息，
 * 与 createAvalonCurrentStatus 拼成摘要条首行。
 */
import type { AvalonPhaseKind, AvalonView } from '@game-judge/game-engine/games/avalon/public';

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

export function currentAvalonRound(state: AvalonView) {
  const record = state.roundHistory.at(-1);
  if (record === undefined) throw new Error('[FAIL-FAST] Missing current Avalon round');
  return record;
}

export function createAvalonStatusContext(state: AvalonView): string | null {
  switch (state.phase) {
    case 'nominate':
    case 'vote': {
      const { round, proposals } = currentAvalonRound(state);
      return `${formatAvalonQuestLabel(round)} · 第${Math.min(proposals.length + 1, state.config.vetoLimit)}次提案`;
    }
    case 'voteResult':
    case 'quest':
    case 'questResult':
    case 'lady':
      return formatAvalonQuestLabel(currentAvalonRound(state).round);
    case 'ended':
      return AVALON_PHASE_LABELS.ended;
    case 'lobby':
    case 'viewing':
    case 'night':
    case 'assassin':
      return null;
  }
}
