/**
 * Local persistence for the assistant bubble position: one position per user, app-wide. A read
 * discards a corrupt or outdated entry (the default position shows); a write of a non-finite
 * position fails fast (`discardableEntry.ts`).
 */

import { z } from 'zod';

import {
  discardStoredEntry,
  parseStoredJson,
  summarizeIssues,
} from '@/services/assistant/discardableEntry';
import { storage } from '@/services/infra/localStorage';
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

/** The user's placed position, or null for the default one (none stored, or discarded). */
export function readAssistantBubblePosition(userId: string): AssistantBubblePosition | null {
  const key = getStorageKey(userId);
  const raw = storage.getString(key);
  if (raw === undefined) return null;
  const json = parseStoredJson(raw);
  if (!('value' in json)) {
    discardStoredEntry(key, 'Stored assistant bubble position discarded', json, {});
    return null;
  }
  const parsed = storedPositionSchema.safeParse(json.value);
  if (!parsed.success) {
    discardStoredEntry(
      key,
      'Stored assistant bubble position discarded',
      { kind: 'invalid_schema', issues: summarizeIssues(parsed.error) },
      {},
    );
    return null;
  }
  return { x: parsed.data.x, y: parsed.data.y };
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
