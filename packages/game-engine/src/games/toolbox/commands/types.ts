/** 工具箱公共命令。操作者来自认证上下文，房主可指定移除入座的账号。 */

import type { RoomProfileUpdateCommand } from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { ToolboxConfig } from '../state/types';

export type ToolboxPublicCommand =
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'toolbox.member.join'; readonly profile: RoomSeatProfile }
  | { readonly type: 'toolbox.member.leave' }
  | { readonly type: 'toolbox.seat.take' }
  | { readonly type: 'toolbox.seat.release' }
  | { readonly type: 'toolbox.seat.remove'; readonly userId: string }
  | { readonly type: 'toolbox.seats.clear' }
  | {
      readonly type: 'toolbox.config.update';
      readonly config: ToolboxConfig;
      readonly configVersion: number;
    }
  | { readonly type: 'toolbox.session.begin'; readonly configVersion: number }
  | { readonly type: 'toolbox.session.end'; readonly sessionId: string }
  | {
      readonly type: 'toolbox.dice.setCount';
      readonly count: number;
      readonly instanceId: string;
      readonly cupVersion: number;
    }
  | { readonly type: 'toolbox.dice.roll'; readonly instanceId: string; readonly cupVersion: number }
  | {
      readonly type: 'toolbox.dice.reveal';
      readonly instanceId: string;
      readonly cupVersion: number;
    }
  | {
      readonly type: 'toolbox.dice.toggleHold';
      readonly dieId: number;
      readonly instanceId: string;
      readonly cupVersion: number;
    };

/** 工具箱没有系统命令：无计时、无结算、无机器人。 */
export type ToolboxCommand = ToolboxPublicCommand;
