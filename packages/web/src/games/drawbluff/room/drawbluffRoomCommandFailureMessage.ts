/**
 * 画里有话命令失败文案的唯一来源。
 *
 * 引擎只发稳定英文码（`DRAWBLUFF_REASONS`），匹配走常量引用、不手抄码原文。
 */

import {
  DRAWBLUFF_REASONS,
  type DrawbluffView,
} from '@game-judge/game-engine/games/drawbluff/public';

import {
  createRoomCommandFailureMessage,
  ROOM_COMMAND_FAILURE_OCCUPIED_OUT_OF_RANGE,
  ROOM_COMMAND_FAILURE_SEATS_NOT_FULL,
  ROOM_COMMAND_FAILURE_WRONG_PHASE,
} from '@/features/room/link/createRoomCommandFailureMessage';

/** 把房间命令的失败原因翻译成用户可读的中文。 */
export const getDrawbluffRoomCommandFailureMessage = createRoomCommandFailureMessage<DrawbluffView>(
  {
    [DRAWBLUFF_REASONS.config]: '配置无效，请检查人数设置',
    [DRAWBLUFF_REASONS.phase]: ROOM_COMMAND_FAILURE_WRONG_PHASE,
    [DRAWBLUFF_REASONS.notHostStart]: '只有房主可以开始游戏',
    [DRAWBLUFF_REASONS.notHostRestart]: '只有房主可以重新开始',
    [DRAWBLUFF_REASONS.full]: ROOM_COMMAND_FAILURE_SEATS_NOT_FULL,
    [DRAWBLUFF_REASONS.occupied]: ROOM_COMMAND_FAILURE_OCCUPIED_OUT_OF_RANGE,
    [DRAWBLUFF_REASONS.stale]: '阶段已变化，请重试',
    [DRAWBLUFF_REASONS.notParticipant]: '请先入座',
    [DRAWBLUFF_REASONS.notGuesser]: '画手不能参与本幅画的猜答',
    [DRAWBLUFF_REASONS.alreadySubmitted]: '你已经提交过了',
    [DRAWBLUFF_REASONS.answerEmpty]: '请输入答案',
    [DRAWBLUFF_REASONS.answerTooLong]: '答案不能超过32个字',
    [DRAWBLUFF_REASONS.answerDuplicate]: '答案重复，请换一个',
    [DRAWBLUFF_REASONS.optionInvalid]: '选项已失效，请重新选择',
    [DRAWBLUFF_REASONS.ownAnswer]: '不能选择自己写的答案',
    [DRAWBLUFF_REASONS.alreadyReacted]: '每幅画只能送一次互动',
    [DRAWBLUFF_REASONS.deadline]: '已过截止时间或倒计时尚未结束，请以当前画面为准',
    [DRAWBLUFF_REASONS.notHostRetrySettle]: '只有房主可以重新推进',
  },
);
