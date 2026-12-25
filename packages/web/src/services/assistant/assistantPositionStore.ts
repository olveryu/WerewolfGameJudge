/**
 * Local persistence for the assistant bubble position: one position per user, app-wide. A read is
 * pure and returns the discard of a corrupt or outdated entry for the caller's Effect (the default
 * position shows); a write of a non-finite position fails fast
 * (`services/infra/discardableEntry.ts`).
 */

import { z } from 'zod';

import { storage } from '@/platform/storage/localStorage';
import { decodeWithSchema, loadDiscardableEntry } from '@/services/infra/discardableEntry';
import { log } from '@/utils/logger';

const positionLog = log.extend('Assistant');

const STORAGE_KEY_PREFIX = '@assistant:bubble-position:';
const STORAGE_VERSION = 1;

export interface AssistantBubblePosition {
  readonly x: number;
  readonly y: number;
}

// `z.number()` accepts finite numbers only.
const storedPositionSchema = z.strictObject({
  version: z.literal(STORAGE_VERSION),
  x: z.number(),
  y: z.number(),
});

function getStorageKey(userId: string): string {
  if (userId.length === 0) throw new Error('Assistant bubble user ID must not be empty');
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId)}`;
}

/** Restore the default position, which follows the screen rather than a saved coordinate. */
export function resetAssistantPosition(userId: string): void {
  storage.remove(getStorageKey(userId));
}

/** Read the user's explicit opt-out independently of the last position. */
export function loadHiddenSeal(userId: string) {
  return loadDiscardableEntry({
    storage,
    key: `${getStorageKey(userId)}:hidden`,
    decode: (json) => decodeWithSchema(z.literal(true), json),
    logger: positionLog,
    message: 'Stored assistant visibility discarded',
    fields: {},
  });
}

/** Keep a hidden seal hidden across room changes, without disabling menu access. */
export function saveHiddenSeal(userId: string, hidden: boolean): void {
  const key = `${getStorageKey(userId)}:hidden`;
  if (hidden) storage.set(key, JSON.stringify(true));
  else storage.remove(key);
}

export interface LoadedAssistantBubblePosition {
  /** The user's placed position, or null for the default one (none stored, or discarded). */
  readonly position: AssistantBubblePosition | null;
  /** Logs and removes a corrupt or outdated entry; run it in an Effect (`discardableEntry.ts`). */
  readonly discard: (() => void) | null;
}

/** The user's placed position, read without side effects. */
export function readAssistantBubblePosition(userId: string): LoadedAssistantBubblePosition {
  const loaded = loadDiscardableEntry({
    storage,
    key: getStorageKey(userId),
    decode: (json) => decodeWithSchema(storedPositionSchema, json),
    logger: positionLog,
    message: 'Stored assistant bubble position discarded',
    fields: {},
  });
  return {
    position:
      loaded.stored === null ? null : { x: loaded.stored.value.x, y: loaded.stored.value.y },
    discard: loaded.discard,
  };
}

export function writeAssistantBubblePosition(
  userId: string,
  position: AssistantBubblePosition,
): void {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    const message = 'Assistant bubble position must contain finite coordinates';
    positionLog.error(message, { reason: 'position_write_failed' });
    throw new Error(`[FAIL-FAST] ${message}`);
  }
  const stored: z.infer<typeof storedPositionSchema> = {
    version: STORAGE_VERSION,
    x: position.x,
    y: position.y,
  };
  storage.set(getStorageKey(userId), JSON.stringify(stored));
}
