/**
 * 对局摘要条的阶段语境（「任务二 · 第1次提案」「本局结束」等）：纯公开信息，
 * 与 createAvalonCurrentStatus 拼成摘要条首行。
 */
import type { AvalonView } from '@game-judge/game-engine/games/avalon/public';

import { formatAvalonQuestLabel } from './policy/avalonInteractionPolicy';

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
      return '本局结束';
    case 'lobby':
    case 'viewing':
    case 'night':
    case 'assassin':
      return null;
  }
}
