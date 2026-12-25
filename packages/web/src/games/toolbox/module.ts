/** 聚会工具 client module, on the shared room infrastructure. */
import {
  projectToolboxStateForUser,
  TOOLBOX_STATE_CODEC,
  type ToolboxPublicCommand,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';

import { createRulesGuideScreen } from '@/components/RulesGuidePage';
import { defineClientGameModule } from '@/games/model/defineClientGameModule';
import { roomViewDecoder } from '@/platform/realtime/RoomLink';

import { toolboxAssistant } from './assistant';
import { ToolboxConfigScreen } from './config/ToolboxConfigScreen';
import { toolboxHome } from './home';
import { toolboxGameNavigation } from './navigation/toolboxGameNavigation';
import { toolboxReview } from './review/toolboxReview';
import { ToolboxRoomScreen } from './room/ToolboxRoomScreen';
import { TOOLBOX_RULES } from './rules';

export const createToolboxClientModule = defineClientGameModule<
  'toolbox',
  ToolboxView,
  ToolboxPublicCommand
>({
  gameType: 'toolbox',
  assistant: toolboxAssistant,
  home: toolboxHome.mode,
  stateCodec: roomViewDecoder(TOOLBOX_STATE_CODEC, projectToolboxStateForUser),
  navigation: toolboxGameNavigation,
  RoomScreen: ToolboxRoomScreen,
  // 工具选择与身份编辑超出 schema 表单的表达力，使用游戏自有设置页。
  config: () => ToolboxConfigScreen,
  GuideScreen: createRulesGuideScreen(TOOLBOX_RULES),
  review: toolboxReview,
  // 工具箱没有编号座位，但所有成员都能同步公开名单资料。
  isUserSeated: () => false,
  canSyncProfile: (view, userId) => view.isViewerMember && view.viewerUserId === userId,
  canSwitchAccount: (view) => view.phase.kind === 'preparing' && !view.phase.isViewerSeated,
});
