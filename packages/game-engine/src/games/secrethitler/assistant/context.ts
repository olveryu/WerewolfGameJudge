/**
 * Secret Hitler assistant request: the viewer's context, built from the viewer's own view model
 * only. Known teammates are present only during the night, like the view model itself.
 */

import { z } from 'zod';

import { assistantChatAskSchema, createAssistantRequestSchema } from '../../../platform/assistant';
import type { SecrethitlerViewModel } from '../domain/visibility';
import { SECRETHITLER_PHASES, SECRETHITLER_ROLES, type SecrethitlerRole } from '../state/types';

const seatSchema = z.number().int().min(0);
const policySchema = z.enum(['liberal', 'fascist']);
const roleSchema = z.enum(SECRETHITLER_ROLES);

export const secrethitlerAssistantContextSchema = z
  .strictObject({
    phase: z.enum(SECRETHITLER_PHASES),
    mySeat: seatSchema.nullable(),
    /** Null for spectators and before identities are dealt. */
    myIdentity: roleSchema.nullable(),
    playerCount: z.number().int().min(0),
    livingSeats: z.array(seatSchema),
    presidentSeat: seatSchema.nullable(),
    chancellorSeat: seatSchema.nullable(),
    electionTracker: z.number().int().min(0),
    liberalPolicies: z.number().int().min(0),
    fascistPolicies: z.number().int().min(0),
    vetoUnlocked: z.boolean(),
    /** The viewer's own policy hand while legislating; null otherwise. */
    myHand: z.array(policySchema).nullable(),
    /** The president's policy peek; null otherwise. */
    policyPreview: z.array(policySchema).nullable(),
    /** Teammates the viewer recognizes during the night; empty otherwise. */
    knownFascists: z.array(
      z.strictObject({ seat: seatSchema, identity: z.enum(['fascist', 'hitler']) }),
    ),
    /** The investigating president's own result; null otherwise. */
    myInvestigation: z.strictObject({ targetSeat: seatSchema, faction: policySchema }).nullable(),
    winner: policySchema.nullable(),
  })
  .refine(
    (context) =>
      context.mySeat !== null ||
      (context.myIdentity === null &&
        context.myHand === null &&
        context.policyPreview === null &&
        context.knownFascists.length === 0 &&
        context.myInvestigation === null),
    { message: 'A spectator cannot have private Secret Hitler information' },
  );
export type SecrethitlerAssistantContext = z.infer<typeof secrethitlerAssistantContextSchema>;

export const secrethitlerAssistantAskSchema = assistantChatAskSchema;
export type SecrethitlerAssistantAsk = z.infer<typeof secrethitlerAssistantAskSchema>;

export const secrethitlerAssistantRequestSchema = createAssistantRequestSchema(
  secrethitlerAssistantContextSchema,
  secrethitlerAssistantAskSchema,
);

function parseIdentity(identity: string | null): SecrethitlerRole | null {
  if (identity === null) return null;
  const role = SECRETHITLER_ROLES.find((candidate) => candidate === identity);
  if (role === undefined) {
    throw new Error(`[FAIL-FAST] Unknown Secret Hitler identity: ${identity}`);
  }
  return role;
}

/** The viewer's own projection, public only for a spectator. */
export function buildSecrethitlerAssistantContext(
  viewModel: SecrethitlerViewModel,
): SecrethitlerAssistantContext {
  return {
    phase: viewModel.phase,
    mySeat: viewModel.mySeat,
    myIdentity: parseIdentity(viewModel.myIdentity),
    playerCount: viewModel.configuredPlayerCount,
    livingSeats: [...viewModel.livingSeats],
    presidentSeat: viewModel.presidentSeat,
    chancellorSeat: viewModel.chancellorSeat,
    electionTracker: viewModel.electionTracker,
    liberalPolicies: viewModel.liberalPolicies,
    fascistPolicies: viewModel.fascistPolicies,
    vetoUnlocked: viewModel.vetoUnlocked,
    myHand: viewModel.myHand === null ? null : [...viewModel.myHand],
    policyPreview: viewModel.policyPreview === null ? null : [...viewModel.policyPreview],
    knownFascists: viewModel.knownFascists.map(({ seat, identity }) => ({ seat, identity })),
    myInvestigation:
      viewModel.myInvestigation === null
        ? null
        : {
            targetSeat: viewModel.myInvestigation.targetSeat,
            faction: viewModel.myInvestigation.faction,
          },
    winner: viewModel.winner,
  };
}
