/**
 * Settlement completion payloads (AU-42).
 *
 * V2 records every human seat before filtering reward and stats eligibility.
 * Bot matches emit nothing; below-threshold human matches are practice.
 *
 * Exactly-once: each game emits the effect from behind a one-way
 * phase transition into its terminal phase, so the emitting branch
 * is unreachable twice. Avalon is the registered exception: its
 * terminal event can be produced by several converging end paths
 * (quests, veto limit, assassination), so it carries an explicit
 * xpSettled state flag and checks it at every emission site.
 */

import { z } from 'zod';

const historyPlayerSchema = z.strictObject({
  userId: z.string().min(1),
  seat: z.int().nonnegative(),
  role: z.string().min(1).nullable(),
  team: z.string().min(1).nullable(),
  outcome: z.enum(['win', 'loss', 'draw']).nullable(),
  score: z.number().nullable(),
  details: z.record(z.string().min(1), z.number()).nullable(),
});

export const historySchema = z
  .strictObject({
    practice: z.boolean(),
    players: z.array(historyPlayerSchema).min(1),
  })
  .refine(
    ({ players }) =>
      new Set(players.map(({ userId }) => userId)).size === players.length &&
      players.every(({ seat }, index) => index === 0 || seat > players[index - 1]!.seat),
    'History requires unique users in ascending seat order',
  );

type HistoryPlayer = Readonly<Omit<z.infer<typeof historyPlayerSchema>, 'details'>> & {
  readonly details: Readonly<Record<string, number>> | null;
};
export interface MatchHistory {
  readonly practice: boolean;
  readonly players: readonly HistoryPlayer[];
}

export interface GameCompletionPayload {
  readonly roundId: string;
  readonly completedAt: number;
  readonly participantUserIds: readonly string[];
}

export interface GameCompletionStatsFact {
  readonly userId: string;
}

export interface GameCompletionPayloadV2<
  TFact extends GameCompletionStatsFact,
> extends GameCompletionPayload {
  readonly completionVersion: 2;
  readonly stats: readonly TFact[];
  readonly history?: MatchHistory;
}

export function gameCompletionPayloadV2Schema<TFact extends GameCompletionStatsFact>(
  factSchema: z.ZodType<TFact>,
) {
  return z
    .strictObject({
      roundId: z.string().min(1),
      completedAt: z.number().refine((value) => Number.isSafeInteger(value) && value >= 0),
      participantUserIds: z.array(z.string().min(1)),
      completionVersion: z.literal(2),
      stats: z.array(factSchema),
      history: historySchema.optional(),
    })
    .superRefine((payload, context) => {
      const participantUserIds = payload.participantUserIds;
      const statsUserIds = payload.stats.map((fact) => fact.userId);
      const historyUsers = payload.history?.players.map(({ userId }) => userId);
      if (historyUsers && participantUserIds.some((userId) => !historyUsers.includes(userId))) {
        context.addIssue({
          code: 'custom',
          message: 'Participants must appear in history',
          path: ['history'],
        });
      }
      if (
        new Set(participantUserIds).size !== participantUserIds.length ||
        new Set(statsUserIds).size !== statsUserIds.length ||
        participantUserIds.length !== statsUserIds.length ||
        participantUserIds.some((userId, index) => statsUserIds[index] !== userId)
      ) {
        context.addIssue({
          code: 'custom',
          message: 'stats users must match participantUserIds in seat order',
          path: ['stats'],
        });
      }
    });
}

export function buildGameCompletionPayloadV2<
  TSeat extends { readonly seat: number; readonly userId: string },
  TFact extends GameCompletionStatsFact,
>(input: {
  readonly roundId: string;
  readonly completedAt: number;
  readonly humans: readonly TSeat[];
  /** Count from the full playing roster, including bots. */
  readonly playerCount: number;
  readonly minimumHumanPlayers: number;
  readonly includeSeat?: (seat: TSeat) => boolean;
  /** Unfiltered facts, in human seat order. */
  readonly stats: readonly TFact[];
  readonly result?: (fact: TFact, seat: TSeat) => Partial<Omit<HistoryPlayer, 'userId' | 'seat'>>;
}): GameCompletionPayloadV2<TFact> | null {
  if (input.humans.length !== input.playerCount || input.playerCount === 0) return null;
  validateMinimum(input.minimumHumanPlayers);
  if (
    input.humans.length !== input.stats.length ||
    input.humans.some(({ userId }, index) => input.stats[index]?.userId !== userId)
  ) {
    throw new Error('Completion stats users must match all humans in seat order');
  }
  const stats: TFact[] = [];
  const players = input.humans.map((human, index): HistoryPlayer => {
    const fact = input.stats[index]!;
    if (!input.includeSeat || input.includeSeat(human)) stats.push(fact);
    const result = input.result?.(fact, human);
    const details: Record<string, number> = { ...result?.details };
    for (const [key, value] of Object.entries(fact)) {
      if (key !== 'gamesPlayed' && typeof value === 'number') details[key] = value;
    }
    return {
      userId: human.userId,
      seat: human.seat,
      role: null,
      team: null,
      outcome: null,
      score: null,
      ...result,
      details: Object.keys(details).length ? details : null,
    };
  });
  return {
    roundId: input.roundId,
    completedAt: input.completedAt,
    participantUserIds: stats.map(({ userId }) => userId),
    completionVersion: 2,
    stats,
    history: { practice: players.length < input.minimumHumanPlayers, players },
  };
}

function validateMinimum(minimum: number) {
  if (!Number.isSafeInteger(minimum) || minimum < 0) {
    throw new Error('Minimum human player count must be a non-negative safe integer');
  }
}

export function buildGameCompletionPayload<
  TSeat extends { readonly seat: number; readonly userId: string },
>(input: {
  readonly roundId: string;
  readonly completedAt: number;
  /** The game's human seats, in seat order. */
  readonly humans: readonly TSeat[];
  readonly minimumHumanPlayers: number;
  /** Narrows the rewarded humans (authorship filters); defaults to every supplied human. */
  readonly includeSeat?: (seat: TSeat) => boolean;
}): GameCompletionPayload | null {
  validateMinimum(input.minimumHumanPlayers);
  if (input.humans.length < input.minimumHumanPlayers) return null;
  const participantUserIds = input.humans
    .filter((seat) => input.includeSeat === undefined || input.includeSeat(seat))
    .map((seat) => seat.userId);
  return { roundId: input.roundId, completedAt: input.completedAt, participantUserIds };
}
