/**
 * 狼人杀（状态 × 观看者）底部提示矩阵声明：逐格事实以
 * werewolfGuidanceMatrix.test.ts 对账为准——guide 句经真实的
 * buildWerewolfGuideMessage 派生，再过 createWerewolfRoomShellModel
 * 的三路合成（行动句 / 夜晚等待句 / guide 句）。格子语义为阶段入口态。
 * Day 的底部句由警长竞选给出（无个人竞选键时为等待句，有则无句，均非
 * guide 句），故声明为豁免，测试里另钉等待句；竞选键在行动区上层，警长
 * 详情在查阅栏记录格、有已结算轮次后才出现。Ended 的操作由行动区承载，
 * guide 句同为豁免。
 */
import { GameStatus } from '@game-judge/game-engine/games/werewolf/public';

import {
  GUIDANCE_MESSAGE,
  guidanceExempt,
  type RoomGuidanceMatrix,
} from '@/features/room/model/RoomGuidanceMatrix';

const DAY_SHERIFF_ELECTION = guidanceExempt(
  '警长竞选：无个人竞选键时底部句为竞选等待句，有则无底部句；竞选键在行动区上层，警长详情在查阅栏记录格（有已结算轮次后出现）',
);

export const WEREWOLF_GUIDANCE_MATRIX: RoomGuidanceMatrix<GameStatus> = {
  [GameStatus.Unseated]: {
    host: guidanceExempt('房主由房主面板与座位盘承载入座进度'),
    seated: GUIDANCE_MESSAGE,
    spectator: GUIDANCE_MESSAGE,
  },
  [GameStatus.Seated]: {
    host: guidanceExempt('房主由房主面板承载发牌动作'),
    seated: GUIDANCE_MESSAGE,
    spectator: GUIDANCE_MESSAGE,
  },
  [GameStatus.Assigned]: {
    host: guidanceExempt(
      '房主同为玩家，未查看时查看身份由底部查看按钮承载；看过后状态栏为全员查看等待句；开始门归房主面板',
    ),
    seated: GUIDANCE_MESSAGE,
    spectator: GUIDANCE_MESSAGE,
  },
  [GameStatus.Ready]: {
    host: guidanceExempt('房主由房主面板承载开始游戏动作'),
    seated: GUIDANCE_MESSAGE,
    spectator: GUIDANCE_MESSAGE,
  },
  [GameStatus.Ongoing]: {
    host: GUIDANCE_MESSAGE,
    seated: GUIDANCE_MESSAGE,
    spectator: GUIDANCE_MESSAGE,
  },
  [GameStatus.Day]: {
    host: DAY_SHERIFF_ELECTION,
    seated: DAY_SHERIFF_ELECTION,
    spectator: DAY_SHERIFF_ELECTION,
  },
  [GameStatus.Ended]: {
    host: guidanceExempt('Ended 的操作由行动区承载'),
    seated: guidanceExempt('Ended 的操作由行动区承载'),
    spectator: guidanceExempt('Ended 的操作由行动区承载'),
  },
};
