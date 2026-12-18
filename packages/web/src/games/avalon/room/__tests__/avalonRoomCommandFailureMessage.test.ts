/** 阿瓦隆命令失败文案：覆盖开局门槛、队员人数占位文案与刺杀相关 reason。 */

import type { AvalonState } from '@game-judge/game-engine/games/avalon/public';

import { rejectedRoomCommand } from '@/test-utils/roomCommand';

import { getAvalonRoomCommandFailureMessage } from '../avalonRoomCommandFailureMessage';

describe('getAvalonRoomCommandFailureMessage', () => {
  it('explains the full-room start requirement', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_room_not_full', 'command-0'),
      ),
    ).toBe('请先坐满所有座位。');
  });

  it('passes through the team-size reason with the required count', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_team_size_invalid:3', 'command-1'),
      ),
    ).toBe('队员人数必须为 3 人');
  });

  it('maps the night-strike rejection', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_no_strike_at_night', 'command-2'),
      ),
    ).toBe('晚上阶段不能刺杀');
  });

  it('maps the mark-bots host gate and the deadline rejection', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_not_host_mark_bots', 'command-4'),
      ),
    ).toBe('只有房主可以标记机器人');
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_deadline_not_reached', 'command-5'),
      ),
    ).toBe('已过截止时间或还没到揭晓时间，请以当前画面为准');
  });

  it('maps the good-must-succeed rejection', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('avalon_good_must_succeed', 'command-3'),
      ),
    ).toBe('好人只能出成功牌');
  });

  it('delegates platform-level reason codes to the shared translator', () => {
    expect(
      getAvalonRoomCommandFailureMessage(
        rejectedRoomCommand<AvalonState>('room_initialization_conflict', 'command-4'),
      ),
    ).toBe('房间初始化冲突，请重新创建');
  });
});
