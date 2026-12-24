import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';

/** Public phase names for the room and assistant, independent of the viewer's night step. */
export const WEREWOLF_PHASE_LABELS: Readonly<Record<GameStatus, string>> = {
  [GameStatus.Unseated]: '待开局',
  [GameStatus.Seated]: '待开局',
  [GameStatus.Assigned]: '已发牌',
  [GameStatus.Ready]: '准备开局',
  [GameStatus.Ongoing]: '夜晚',
  [GameStatus.Day]: '白天',
  [GameStatus.Ended]: '本局结束',
};
