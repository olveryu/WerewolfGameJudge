/** Secret Hitler assistant route: the shared factory with its request schema and prompts. */

import { secrethitlerAssistantRequestSchema } from '@game-judge/game-engine/games/secrethitler/public';

import { createAssistantRoute } from '../../../features/assistant/assistantRoute';
import { buildSecrethitlerSystemPrompt, buildSecrethitlerTurn } from './prompt';

export const secrethitlerAssistantRoute = createAssistantRoute({
  gameType: 'secrethitler',
  requestSchema: secrethitlerAssistantRequestSchema,
  buildSystemPrompt: buildSecrethitlerSystemPrompt,
  buildTurn: buildSecrethitlerTurn,
});
