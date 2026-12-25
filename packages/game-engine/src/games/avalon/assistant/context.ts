/**
 * Avalon assistant request: the viewer's context, built from the viewer's own view model only.
 * Night knowledge is present only while the view model carries it (during that night step).
 */

import { z } from 'zod';

import { assistantChatAskSchema, createAssistantRequestSchema } from '../../../platform/assistant';
import type { AvalonViewModel } from '../domain/visibility';
import { AVALON_PHASES, AVALON_ROLES } from '../state/types';

const seatSchema = z.number().int().min(0);
const seatsSchema = z.array(seatSchema);

export const avalonAssistantContextSchema = z
  .strictObject({
    phase: z.enum(AVALON_PHASES),
    mySeat: seatSchema.nullable(),
    /** Null for spectators and before roles are dealt. */
    myRole: z.enum(AVALON_ROLES).nullable(),
    playerCount: z.number().int().min(0),
    leaderSeat: seatSchema.nullable(),
    /** Public quest track. */
    questResults: z.array(z.enum(['success', 'fail'])),
    rejectStreak: z.number().int().min(0),
    vetoLimit: z.number().int().min(0),
    /** The proposal under vote; null outside voting. */
    proposedSeats: seatsSchema.nullable(),
    /** The team on the quest; null outside the quest. */
    teamSeats: seatsSchema.nullable(),
    /** What the viewer's role sees in the current night step; null otherwise. */
    evilPeers: seatsSchema.nullable(),
    merlinSees: seatsSchema.nullable(),
    percivalSees: seatsSchema.nullable(),
    ladyHolderSeat: seatSchema.nullable(),
    /** Public lady-of-the-lake checks: who checked whom, never the result. */
    ladyChecks: z.array(z.strictObject({ holderSeat: seatSchema, targetSeat: seatSchema })),
    /** The viewer's own pending lady result (holder only). */
    myLadyResult: z
      .strictObject({ targetSeat: seatSchema, faction: z.enum(['good', 'evil']) })
      .nullable(),
    winner: z.enum(['good', 'evil']).nullable(),
  })
  .refine(
    (context) =>
      context.mySeat !== null ||
      (context.myRole === null &&
        context.evilPeers === null &&
        context.merlinSees === null &&
        context.percivalSees === null &&
        context.myLadyResult === null),
    { message: 'A spectator cannot have private Avalon information' },
  );
export type AvalonAssistantContext = z.infer<typeof avalonAssistantContextSchema>;

export const avalonAssistantAskSchema = assistantChatAskSchema;
export type AvalonAssistantAsk = z.infer<typeof avalonAssistantAskSchema>;

export const avalonAssistantRequestSchema = createAssistantRequestSchema(
  avalonAssistantContextSchema,
  avalonAssistantAskSchema,
);

/** The viewer's own projection, public only for a spectator. */
export function buildAvalonAssistantContext(viewModel: AvalonViewModel): AvalonAssistantContext {
  return {
    phase: viewModel.phase,
    mySeat: viewModel.mySeat,
    myRole: viewModel.myRole,
    playerCount: viewModel.playerCount,
    leaderSeat: viewModel.leaderSeat,
    questResults: [...viewModel.questResults],
    rejectStreak: viewModel.rejectStreak,
    vetoLimit: viewModel.vetoLimit,
    proposedSeats: viewModel.proposedSeats === null ? null : [...viewModel.proposedSeats],
    teamSeats: viewModel.teamSeats === null ? null : [...viewModel.teamSeats],
    evilPeers: viewModel.evilPeers === null ? null : [...viewModel.evilPeers],
    merlinSees: viewModel.merlinSees === null ? null : [...viewModel.merlinSees],
    percivalSees: viewModel.percivalSees === null ? null : [...viewModel.percivalSees],
    ladyHolderSeat: viewModel.lady === null ? null : viewModel.lady.holderSeat,
    ladyChecks: viewModel.ladyHistory.map(({ holderSeat, targetSeat }) => ({
      holderSeat,
      targetSeat,
    })),
    myLadyResult:
      viewModel.ladyCheckResult === null
        ? null
        : {
            targetSeat: viewModel.ladyCheckResult.targetSeat,
            faction: viewModel.ladyCheckResult.faction,
          },
    winner: viewModel.winner,
  };
}
