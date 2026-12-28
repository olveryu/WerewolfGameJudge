import type { SecrethitlerPhaseKind } from '@game-judge/game-engine/games/secrethitler/public';

import {
  ENDED_HOST_GUIDANCE,
  FIRST_VIEW_GUIDANCE,
  GUIDANCE_MESSAGE,
  guidanceExempt,
  type RoomGuidanceMatrix,
} from '@/features/room/model/RoomGuidanceMatrix';

const activeGuidance = {
  host: GUIDANCE_MESSAGE,
  seated: GUIDANCE_MESSAGE,
  spectator: GUIDANCE_MESSAGE,
};

export const SECRETHITLER_GUIDANCE_MATRIX: RoomGuidanceMatrix<SecrethitlerPhaseKind> = {
  lobby: {
    host: guidanceExempt('房主任务卡承载分配身份动作'),
    seated: GUIDANCE_MESSAGE,
    spectator: guidanceExempt('旁观者从座位盘查看入座进度'),
  },
  viewing: {
    host: FIRST_VIEW_GUIDANCE,
    seated: FIRST_VIEW_GUIDANCE,
    spectator: GUIDANCE_MESSAGE,
  },
  night: activeGuidance,
  election: activeGuidance,
  voting: activeGuidance,
  legislativePresident: activeGuidance,
  legislativeChancellor: activeGuidance,
  vetoResponse: activeGuidance,
  publicResult: activeGuidance,
  executive: activeGuidance,
  investigationResult: activeGuidance,
  ended: {
    host: ENDED_HOST_GUIDANCE,
    seated: GUIDANCE_MESSAGE,
    spectator: guidanceExempt('终局结论与身份由座位盘上方结算面板呈现'),
  },
};
