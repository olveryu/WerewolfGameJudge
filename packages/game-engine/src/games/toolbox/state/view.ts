/**
 * 工具箱本地视图：公开配置、计数和当前用户本人的状态。不含其他人的
 * 骰盅或手牌、分类剩余数或随机种子。名单公开账号、资料与入座资格。
 *
 * 本人数据「缺席」（观众、工具未启用）用 `null` 或 `spectator` 表示，
 * 与「尚未摇」（空骰盅）严格区分。
 */

import type { BaseGameState } from '../../../platform/protocol/roomSnapshot';
import { type RoomSeatProfile } from '../../../platform/room/roster';
import {
  type TOOLBOX_GAME_TYPE,
  type ToolboxConfig,
  type ToolboxDiceCup,
  type ToolboxIdentityConfig,
} from './types';

export interface ToolboxIdentityRoundView {
  readonly config: ToolboxIdentityConfig;
  /** 仅公开总剩余张数。 */
  readonly remainingTotal: number;
}

export type ToolboxParticipationView =
  | { readonly kind: 'spectator' }
  | {
      readonly kind: 'participant';
      readonly hand: readonly number[];
    };

export type ToolboxPhaseView =
  | {
      readonly kind: 'preparing';
      readonly seatedCount: number;
      readonly isViewerSeated: boolean;
    }
  | {
      readonly kind: 'active';
      readonly sessionId: string;
      readonly participantCount: number;
      readonly identity: ToolboxIdentityRoundView;
      readonly participation: ToolboxParticipationView;
    };

export interface ToolboxView extends BaseGameState<typeof TOOLBOX_GAME_TYPE> {
  readonly viewerUserId: string;
  readonly isViewerMember: boolean;
  readonly memberCount: number;
  readonly roster: readonly {
    readonly userId: string;
    readonly isSeated: boolean;
    readonly profile: RoomSeatProfile;
  }[];
  readonly config: ToolboxConfig;
  readonly configVersion: number;
  readonly dice: { readonly instanceId: string; readonly cup: ToolboxDiceCup } | null;
  readonly phase: ToolboxPhaseView;
}
