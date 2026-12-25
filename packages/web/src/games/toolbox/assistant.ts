import {
  TOOLBOX_ASSISTANT_PHASES,
  type ToolboxView,
} from '@game-judge/game-engine/games/toolbox/public';

import eye from '@/assets/journal/eye.webp';
import normalBack from '@/assets/journal/normal-back.webp';
import { createRulesAssistant } from '@/features/assistant/model/createRulesAssistant';
import { question } from '@/features/assistant/model/GameAssistant';

export const toolboxAssistant = createRulesAssistant<ToolboxView>({
  title: '聚会工具助手',
  greeting: '可以问我参与名单、身份牌和骰盅',
  phaseLabel: (state) => TOOLBOX_ASSISTANT_PHASES[state.phase.kind],
  isParticipant: (state, userId) =>
    state.viewerUserId === userId &&
    state.isViewerMember &&
    (state.phase.kind === 'preparing'
      ? state.phase.isViewerSeated
      : state.phase.participation.kind === 'participant'),
  questions: [
    question('toolbox-action', '怎样分发身份？', normalBack),
    question('toolbox-rules', '怎么查看自己的牌？', eye),
  ],
  shouldPulse: (state) => state.phase.kind === 'active',
});
