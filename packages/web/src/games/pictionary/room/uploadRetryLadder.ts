/** Media upload retry ladder; room commands are durable and need no local retry. The last step repeats. */
export const UPLOAD_RETRY_LADDER_MS = [1_000, 3_000, 10_000] as const;
