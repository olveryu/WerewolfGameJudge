/**
 * Local persistence for assistant messages, per game, user, room and perspective: a read is pure and
 * returns the discard of a corrupt or outdated entry for the caller's Effect, a write of an
 * invalid conversation fails fast (`services/infra/discardableEntry.ts`).
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { parseRoomId } from '@game-judge/game-engine/platform/protocol/roomLocator';
import { z } from 'zod';

import {
  type AssistantMessage,
  assistantMessageSchema,
} from '@/features/assistant/model/AssistantMessage';
import { storage } from '@/platform/storage/localStorage';
import {
  decodeWithSchema,
  type EntryDecoding,
  loadDiscardableEntry,
  summarizeIssues,
} from '@/services/infra/discardableEntry';
import { log } from '@/utils/logger';

const storeLog = log.extend('Assistant');

const STORAGE_KEY_PREFIX = '@assistant:messages:';
const STORAGE_VERSION = 1;
const MAX_PERSISTED_ASSISTANT_MESSAGES = 50;

export interface AssistantStorageOwner {
  readonly gameType: GameType;
  readonly userId: string;
  readonly roomId: string;
  readonly isSeated: boolean;
}

function getStorageKey(owner: AssistantStorageOwner): string {
  if (owner.userId.length === 0) throw new Error('Assistant user ID must not be empty');
  const roomId = parseRoomId(owner.roomId);
  const key = `${STORAGE_KEY_PREFIX}${owner.gameType}:${encodeURIComponent(owner.userId)}:${encodeURIComponent(roomId)}`;
  return owner.isSeated ? key : `${key}:public`;
}

const storedAssistantMessagesSchema = z.strictObject({
  version: z.literal(STORAGE_VERSION),
  messages: z.array(assistantMessageSchema).max(MAX_PERSISTED_ASSISTANT_MESSAGES),
});
type StoredAssistantMessages = z.infer<typeof storedAssistantMessagesSchema>;

/** Persisting an invalid conversation is a bug (only settled messages are ever written): fail fast. */
function invalidWrite(owner: AssistantStorageOwner, issues: string): never {
  const message = 'Assistant messages to persist are invalid';
  storeLog.error(message, {
    gameType: owner.gameType,
    roomId: owner.roomId,
    reason: 'messages_write_failed',
    issues,
  });
  throw new Error(`[FAIL-FAST] ${message}: ${issues}`);
}

function hasDuplicateIds(messages: readonly AssistantMessage[]): boolean {
  return new Set(messages.map(({ id }) => id)).size !== messages.length;
}

function decodeStoredMessages(json: unknown): EntryDecoding<AssistantMessage[]> {
  const decoded = decodeWithSchema(storedAssistantMessagesSchema, json);
  if (!('value' in decoded)) return decoded;
  if (hasDuplicateIds(decoded.value.messages)) {
    return { kind: 'duplicate_id', issues: 'messages: duplicate id' };
  }
  return { value: decoded.value.messages };
}

export interface LoadedAssistantMessages {
  readonly messages: AssistantMessage[];
  /** Logs and removes a corrupt or outdated entry; run it in an Effect (`discardableEntry.ts`). */
  readonly discard: (() => void) | null;
}

/** The room's conversation, read without side effects (a bad entry reads as empty). */
export function readAssistantMessages(owner: AssistantStorageOwner): LoadedAssistantMessages {
  const loaded = loadDiscardableEntry({
    storage,
    key: getStorageKey(owner),
    decode: decodeStoredMessages,
    logger: storeLog,
    message: 'Stored assistant messages discarded',
    fields: { gameType: owner.gameType, roomId: owner.roomId },
  });
  return { messages: loaded.stored === null ? [] : loaded.stored.value, discard: loaded.discard };
}

export function writeAssistantMessages(
  owner: AssistantStorageOwner,
  messages: readonly AssistantMessage[],
): void {
  const parsed = z
    .array(assistantMessageSchema)
    .safeParse(messages.slice(-MAX_PERSISTED_ASSISTANT_MESSAGES));
  if (!parsed.success) return invalidWrite(owner, summarizeIssues(parsed.error));
  if (hasDuplicateIds(parsed.data)) return invalidWrite(owner, 'duplicate id');
  const persisted: StoredAssistantMessages = { version: STORAGE_VERSION, messages: parsed.data };
  storage.set(getStorageKey(owner), JSON.stringify(persisted));
}

export function clearAssistantMessages(owner: AssistantStorageOwner): void {
  storage.remove(getStorageKey(owner));
}
