/** 猜猜我是谁命令失败文案：引擎的每个拒绝码都有中文，平台级 reason 走共享翻译。 */

import { FOREHEAD_REASONS, type ForeheadView } from '@game-judge/game-engine/games/forehead/public';

import { rejectedRoomCommand } from '@/test-utils/roomCommand';

import { getForeheadRoomCommandFailureMessage } from '../foreheadRoomCommandFailureMessage';

const messageFor = (reason: string) =>
  getForeheadRoomCommandFailureMessage(rejectedRoomCommand<ForeheadView>(reason, 'command'));

describe('getForeheadRoomCommandFailureMessage', () => {
  it('says every engine rejection in Chinese, each with its own words', () => {
    const messages = Object.values(FOREHEAD_REASONS).map(messageFor);
    for (const message of messages) expect(message).toMatch(/[\u4e00-\u9fff]/);
    expect(new Set(messages).size).toBe(messages.length);
  });

  it.each([
    [FOREHEAD_REASONS.card, '这张牌现在不能猜'],
    [FOREHEAD_REASONS.skipTarget, '行动玩家已变化，请重新确认'],
    [FOREHEAD_REASONS.removeTarget, '该玩家已不在原座位'],
  ])('explains %s', (reason, message) => {
    expect(messageFor(reason)).toBe(message);
  });

  it('delegates platform-level reason codes to the shared translator', () => {
    expect(messageFor('room_initialization_conflict')).toBe('房间初始化冲突，请重新创建');
  });
});
