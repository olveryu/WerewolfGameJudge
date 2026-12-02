/** Strict local persistence for the assistant bubble position: one position per user, app-wide. */

import { storage } from '@/services/infra/localStorage';
import { log } from '@/utils/logger';

const positionLog = log.extend('Assistant');

const STORAGE_KEY_PREFIX = '@assistant:bubble-position:';
const STORAGE_VERSION = 1;

export interface AssistantBubblePosition {
  readonly x: number;
  readonly y: number;
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getStorageKey(userId: string): string {
  if (userId.length === 0) throw new Error('Assistant bubble user ID must not be empty');
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(userId)}`;
}

function invalidPosition(message: string): never {
  positionLog.error(message, { reason: 'position_invalid' });
  throw new Error(message);
}

export function readAssistantBubblePosition(userId: string): AssistantBubblePosition | null {
  const raw = storage.getString(getStorageKey(userId));
  if (raw === undefined) return null;
  const parsed: unknown = JSON.parse(raw);
  if (!isJsonObject(parsed)) {
    return invalidPosition('Stored assistant bubble position must be an object');
  }
  const keys = Object.keys(parsed).sort();
  if (keys.join(',') !== 'version,x,y') {
    return invalidPosition('Stored assistant bubble position has unsupported fields');
  }
  const version = parsed.version;
  const x = parsed.x;
  const y = parsed.y;
  if (
    version !== STORAGE_VERSION ||
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof y !== 'number' ||
    !Number.isFinite(y)
  ) {
    return invalidPosition('Stored assistant bubble position must contain finite coordinates');
  }
  return { x, y };
}

export function writeAssistantBubblePosition(
  userId: string,
  position: AssistantBubblePosition,
): void {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.y)) {
    const message = 'Assistant bubble position must contain finite coordinates';
    positionLog.error(message, { reason: 'position_write_failed' });
    throw new Error(message);
  }
  storage.set(
    getStorageKey(userId),
    JSON.stringify({ version: STORAGE_VERSION, x: position.x, y: position.y }),
  );
}
