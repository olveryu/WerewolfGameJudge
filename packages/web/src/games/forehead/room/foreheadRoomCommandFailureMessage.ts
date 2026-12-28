/**
 * 猜猜我是谁命令失败文案的唯一来源。
 *
 * 引擎只发稳定英文码（`FOREHEAD_REASONS`），匹配走常量引用、不手抄码原文。
 */

import { FOREHEAD_REASONS, type ForeheadView } from '@game-judge/game-engine/games/forehead/public';

import {
  createRoomCommandFailureMessage,
  ROOM_COMMAND_FAILURE_OCCUPIED_OUT_OF_RANGE,
  ROOM_COMMAND_FAILURE_SEATS_NOT_FULL,
} from '@/features/room/link/createRoomCommandFailureMessage';

/** 把房间命令的失败原因翻译成用户可读的中文。 */
export const getForeheadRoomCommandFailureMessage = createRoomCommandFailureMessage<ForeheadView>({
  [FOREHEAD_REASONS.config]: '设置无效，请检查人数和词库',
  [FOREHEAD_REASONS.phase]: '房间阶段已变化，请重试',
  [FOREHEAD_REASONS.full]: ROOM_COMMAND_FAILURE_SEATS_NOT_FULL,
  [FOREHEAD_REASONS.occupied]: ROOM_COMMAND_FAILURE_OCCUPIED_OUT_OF_RANGE,
  [FOREHEAD_REASONS.themesChanged]: '词库已变化，请重新确认开局',
  [FOREHEAD_REASONS.deck]: '所选词库暂时无法开局',
  [FOREHEAD_REASONS.turn]: '回合已变化，请查看最新牌桌',
  [FOREHEAD_REASONS.notYourTurn]: '还没轮到你',
  [FOREHEAD_REASONS.card]: '这张牌现在不能选',
  [FOREHEAD_REASONS.skipTarget]: '行动玩家已变化，请重新确认',
  [FOREHEAD_REASONS.finished]: '你已结束本局猜测',
  [FOREHEAD_REASONS.removeTarget]: '该玩家已不在原座位',
  [FOREHEAD_REASONS.removeSelf]: '不能把自己移出座位',
});
