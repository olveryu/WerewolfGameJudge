import { z } from 'zod';

import type { StepPresentation } from './types';

const seat = z.int().nonnegative();
const text = z.string();
const availability = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('available') }),
  z.strictObject({ kind: z.literal('unavailable'), reason: text }),
  z.strictObject({ kind: z.literal('hidden') }),
]);
const action = {
  key: text.min(1),
  label: text,
  stance: z.enum(['commit', 'decline']),
  availability,
};
const presentedAction = z.discriminatedUnion('kind', [
  z.strictObject({
    ...action,
    kind: z.literal('pickSeats'),
    min: z.int().nonnegative(),
    max: z.int().positive(),
    seats: z.array(z.strictObject({ seat, unavailableReason: text.nullable() })),
    committed: z.array(seat).nullable(),
  }),
  z.strictObject({ ...action, kind: z.literal('direct'), targetSeat: seat.optional() }),
  z.strictObject({
    ...action,
    kind: z.literal('view'),
    content: z
      .strictObject({
        title: text,
        text,
        recognition: z
          .strictObject({
            notice: text,
            people: z.array(z.strictObject({ seat, identity: text.optional() })),
          })
          .optional(),
        abilityAvailable: z.boolean().optional(),
      })
      .nullable(),
  }),
  z.strictObject({
    ...action,
    kind: z.literal('pickCard'),
    cards: z.array(
      z.strictObject({ index: seat, label: text, unavailableReason: text.nullable() }),
    ),
    hint: text.nullable(),
  }),
]);
const presentation = {
  stepId: text.min(1),
  serial: z.int().nonnegative(),
  title: text,
  message: text.nullable(),
  actions: z.array(presentedAction),
  pendingResult: z
    .strictObject({
      title: text,
      text,
      verdict: z
        .strictObject({
          seat,
          label: text,
          tone: z.enum(['positive', 'negative', 'neutral']),
        })
        .optional(),
    })
    .nullable(),
  progress: z
    .strictObject({ done: z.int().nonnegative(), total: z.int().nonnegative() })
    .nullable(),
  deadlineMs: z.int().nonnegative().nullable(),
};

/** The rendered step only: never transport the step slice, records or private facts. */
export const stepPresentationSchema: z.ZodType<StepPresentation> = z.discriminatedUnion('isActor', [
  z.strictObject({ ...presentation, isActor: z.literal(true), portraitRoleId: text.min(1) }),
  z.strictObject({
    ...presentation,
    isActor: z.literal(false),
    portraitRoleId: z.null(),
    actions: z.array(presentedAction).max(0),
    pendingResult: z.null(),
  }),
]);
