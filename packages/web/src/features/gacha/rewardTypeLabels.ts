/** What each reward type is called on a result card. */
import type { RewardType } from '@game-judge/game-engine/product/rewards';

export const REWARD_TYPE_LABELS: Readonly<Record<RewardType, string>> = {
  avatar: '头像',
  frame: '头像框',
  seatFlair: '座位装饰',
  seatAnimation: '入座动画',
  nameStyle: '名称样式',
  roleRevealEffect: '翻牌特效',
};
