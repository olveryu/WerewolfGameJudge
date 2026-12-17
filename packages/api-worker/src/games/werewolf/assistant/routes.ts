/** Werewolf assistant route: the shared factory with Werewolf's request schema and prompts. */

import { werewolfAssistantRequestSchema } from '@game-judge/game-engine/games/werewolf/public';

import { createAssistantRoute } from '../../../features/assistant/assistantRoute';
import { buildWerewolfSystemPrompt, buildWerewolfTurn } from './prompt';

export const werewolfAssistantRoute = createAssistantRoute({
  gameType: 'werewolf',
  requestSchema: werewolfAssistantRequestSchema,
  buildSystemPrompt: buildWerewolfSystemPrompt,
  buildTurn: buildWerewolfTurn,
});
