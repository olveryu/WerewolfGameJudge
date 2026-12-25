import { TOOLBOX_ASSISTANT_PHASES } from '@game-judge/game-engine/games/toolbox/public';

import { createRulesAssistantRoute } from '../../features/assistant/rulesAssistantRoute';

export const toolboxAssistantRoute = createRulesAssistantRoute({
  gameType: 'toolbox',
  name: '聚会工具',
  phases: TOOLBOX_ASSISTANT_PHASES,
  maxPlayers: null,
  rules: `房主可开启骰子或身份牌，也能同时开启。身份开始前可入座或离座。房主配置身份并开始后，系统随机给已入座者分发身份，参与者点「查看身份」只看自己的牌。中途加入者等房主结束身份后再入座。开启骰子后，成员点「骰子」摇自己的骰盅，掀开查看，点数仅本人可见，可固定部分骰子再摇。不计胜负和奖励。`,
});
