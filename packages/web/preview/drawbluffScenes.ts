/** Intended capture states. The actual viewer and stage come from the rendered room projection. */
export const drawbluffScenes = {
  lobby: ['六人准备', 'lobby', 'host', 0],
  dealing: ['六人准备题目', 'waitingWords', 'host', 1],
  'deal-failed': ['题库不足', 'wordError', 'host', 1],
  'word-select': ['六人选词', 'wordSelect', 'host', 1],
  'word-select-spectator': ['旁观选词', 'wordSelect', 'host', null],
  'word-chosen': ['选词完成', 'wordSelect', 'host', 1],
  drawing: ['六人作画', 'drawing', 'host', 1],
  drawn: ['作画完成', 'drawing', 'host', 1],
  answer: ['编答案', 'writing', 'host', 1],
  'answer-partial': ['已收四份', 'writing', 'host', 1],
  'answer-many': ['旁观多人收稿', 'writing', 'spectator', null],
  'vote-countdown': ['改票倒计时', 'voting', 'host', 1],
  'answer-collecting': ['答案收稿', 'writing', 'host', 1],
  'reveal-shared': ['神猜与共同署名', 'reveal', 'host', 1],
  'answer-drawing-failed': ['图片加载失败', 'writing', 'host', 1],
  'answer-submitted': ['已提交答案', 'writing', 'host', 1],
  'answer-artist': ['画家等待答案', 'writing', 'host', 0],
  'answer-spectator': ['旁观编答案', 'writing', 'host', null],
  vote: ['六人投票', 'voting', 'host', 1],
  'vote-long': ['长答案投票', 'voting', 'host', 1],
  'vote-15': ['十五人投票', 'voting', 'host', 1],
  'vote-artist': ['画家等待投票', 'voting', 'host', 0],
  'vote-spectator': ['旁观投票', 'voting', 'host', null],
  'reveal-host': ['房主揭晓', 'reveal', 'host', 1],
  'reveal-player': ['玩家揭晓', 'reveal', 'u1', 1],
  'reveal-15': ['十五人揭晓', 'reveal', 'u1', 1],
  'reveal-long': ['长昵称揭晓', 'reveal', 'host', 1],
  ended: ['六人结算', 'ended', 'host', 1],
} as const;

export type DrawbluffScreen = keyof typeof drawbluffScenes;

export function drawbluffScene(id: string): id is DrawbluffScreen {
  return Object.hasOwn(drawbluffScenes, id);
}
