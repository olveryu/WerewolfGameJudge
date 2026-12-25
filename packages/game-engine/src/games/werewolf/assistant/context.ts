/**
 * Werewolf assistant request: the viewer's context, built from the viewer's own view model only,
 * and the asks Werewolf accepts besides chat (a role's play guide, a notepad analysis).
 */

import { z } from 'zod';

import { assistantChatAskSchema, createAssistantRequestSchema } from '../../../platform/assistant';
import { GameStatus } from '../domain/models/GameStatus';
import { getWerewolfShownRoleId, isValidRoleId, type RoleId } from '../domain/models/roles';
import type { WerewolfViewModel } from '../domain/visibility';

/** Longest notepad summary the notepad can send for analysis. */
export const WEREWOLF_ASSISTANT_NOTEPAD_MAX_LENGTH = 1500;

const roleIdSchema = z.custom<RoleId>(
  (value) => typeof value === 'string' && isValidRoleId(value),
  'Unknown werewolf role',
);
const seatSchema = z.number().int().min(0);

export const werewolfAssistantContextSchema = z
  .strictObject({
    status: z.enum(GameStatus),
    mySeat: seatSchema.nullable(),
    /** The role as the viewer was shown it (a disguised seer sees the seer); null before dealing. */
    myRoleId: roleIdSchema.nullable(),
    playerCount: z.number().int().min(0),
    /** The public board: every distinct configured role. */
    boardRoleIds: z.array(roleIdSchema),
  })
  .refine((context) => context.mySeat !== null || context.myRoleId === null, {
    message: 'A spectator cannot have a private role',
  });
export type WerewolfAssistantContext = z.infer<typeof werewolfAssistantContextSchema>;

export const werewolfAssistantAskSchema = z.discriminatedUnion('kind', [
  assistantChatAskSchema,
  z.strictObject({ kind: z.literal('roleIntro'), roleId: roleIdSchema }),
  z.strictObject({
    kind: z.literal('notepadAnalysis'),
    text: z.string().min(1).max(WEREWOLF_ASSISTANT_NOTEPAD_MAX_LENGTH),
  }),
]);
export type WerewolfAssistantAsk = z.infer<typeof werewolfAssistantAskSchema>;

export const werewolfAssistantRequestSchema = createAssistantRequestSchema(
  werewolfAssistantContextSchema,
  werewolfAssistantAskSchema,
).refine(({ context, ask }) => context.mySeat !== null || ask.kind !== 'notepadAnalysis', {
  message: 'Personal notepad analysis requires a seat',
});

/**
 * The viewer's context. Only the view model enters, so nothing outside the viewer's own
 * projection can; the own role goes through the disguise the viewer saw.
 */
export function buildWerewolfAssistantContext(
  viewModel: WerewolfViewModel,
): WerewolfAssistantContext {
  return {
    status: viewModel.status,
    mySeat: viewModel.mySeat,
    myRoleId: viewModel.myRole === null ? null : getWerewolfShownRoleId(viewModel.myRole),
    playerCount: viewModel.template.numberOfPlayers,
    boardRoleIds: [...new Set(viewModel.template.roles)],
  };
}
