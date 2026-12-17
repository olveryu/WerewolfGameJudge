/** Avalon assistant route: the shared factory with Avalon's request schema and prompts. */

import { avalonAssistantRequestSchema } from '@game-judge/game-engine/games/avalon/public';

import { createAssistantRoute } from '../../../features/assistant/assistantRoute';
import { buildAvalonSystemPrompt, buildAvalonTurn } from './prompt';

export const avalonAssistantRoute = createAssistantRoute({
  gameType: 'avalon',
  requestSchema: avalonAssistantRequestSchema,
  buildSystemPrompt: buildAvalonSystemPrompt,
  buildTurn: buildAvalonTurn,
});
