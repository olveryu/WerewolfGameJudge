import { GameStatus, type WerewolfView } from '@game-judge/game-engine/games/werewolf/public';

export const SHERIFF_COMPLETED_LABEL = '警长竞选结束';

const PHASE_LABELS: Readonly<Record<GameStatus, string>> = {
  [GameStatus.Unseated]: '待开局',
  [GameStatus.Seated]: '待开局',
  [GameStatus.Assigned]: '已发牌',
  [GameStatus.Ready]: '准备开局',
  [GameStatus.Ongoing]: '夜晚',
  [GameStatus.Day]: '白天',
  [GameStatus.Ended]: '天亮了，后续由现场主持',
};

/** Name the hosting handoff without disclosing the election result to the assistant. */
export function werewolfPhaseLabel(state: WerewolfView): string {
  return state.sheriffElection?.phase === 'completed'
    ? SHERIFF_COMPLETED_LABEL
    : PHASE_LABELS[state.status];
}
