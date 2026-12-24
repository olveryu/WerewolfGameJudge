import {
  AVALON_LADY_MIN_PLAYERS,
  AVALON_LADY_ROUNDS,
  AVALON_QUEST_ROUNDS,
  type AvalonPlayerCount,
  getAvalonFailsNeeded,
  getAvalonQuestSize,
} from '@game-judge/game-engine/games/avalon/public';

const LADY_TIMING = `第 ${AVALON_LADY_ROUNDS.join('、')} 轮任务结算后，若还要继续做任务，才进行查验。`;
export const LADY_CHECK = '持有人选一名从未持有令牌的其他玩家，私下只看阵营，不看角色。';
export const LADY_TRANSFER = '查验后，令牌交给被查验者。';
export const LADY_STEPS = [
  '这是一枚令牌，开局交给首任组队者右手边的玩家。',
  LADY_TIMING,
  LADY_CHECK,
  LADY_TRANSFER,
];
export const QUEST_PLAY = '好人只能出成功，坏人可出成功或失败。';

/** One threshold for the track, the secret choice and the public result. */
export function questFailureText(fails: number): string {
  return `至少 ${fails} 张失败牌才失败`;
}

/** Public facts only. Whether a scheduled check actually happens depends on settlement. */
export function avalonQuestPlan(playerCount: AvalonPlayerCount) {
  const hasLady = playerCount >= AVALON_LADY_MIN_PLAYERS;
  const rounds = AVALON_QUEST_ROUNDS.map((round) => ({
    round,
    size: getAvalonQuestSize(playerCount, round),
    fails: getAvalonFailsNeeded(playerCount, round),
    ladyCheck: hasLady && AVALON_LADY_ROUNDS.some((scheduled) => scheduled === round),
  }));
  const standard = getAvalonFailsNeeded(playerCount, AVALON_QUEST_ROUNDS[0]);
  const exceptions = rounds.filter(({ fails }) => fails !== standard);
  const threshold =
    exceptions.length === 0
      ? `每轮有 ${standard} 张失败牌就失败`
      : `${exceptions.map(({ round, fails }) => `第 ${round} 轮${questFailureText(fails)}`).join('；')}，其余轮次 ${standard} 张就失败`;
  return { rounds, threshold, standard, hasExceptions: exceptions.length > 0, hasLady };
}
