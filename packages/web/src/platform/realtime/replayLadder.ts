/** Delays between replays of one unanswered durable command; the last step repeats. */
export const REPLAY_LADDER_MS = [1_000, 3_000, 10_000, 30_000] as const;
