/**
 * Local persistence for assistant messages, per game, user and room instance: a read discards a
 * corrupt or outdated entry, a write of an invalid conversation fails fast (`discardableEntry.ts`).
 */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { parseRoomId } from '@game-judge/game-engine/platform/protocol/roomLocator';
import { z } from 'zod';

import {
  type AssistantMessage,
  assistantMessageSchema,
} from '@/features/assistant/model/AssistantMessage';
import {
  type DiscardedEntry,
  discardStoredEntry,
  parseStoredJson,
  summarizeIssues,
} from '@/services/assistant/discardableEntry';
import { storage } from '@/services/infra/localStorage';
import { log } from '@/utils/logger';

const storeLog = log.extend('Assistant');

const STORAGE_KEY_PREFIX = '@assistant:messages:';
const STORAGE_VERSION = 1;
const MAX_PERSISTED_ASSISTANT_MESSAGES = 50;

export interface AssistantStorageOwner {
  readonly gameType: GameType;
  readonly userId: string;
  readonly roomId: string;
}

function getStorageKey(owner: AssistantStorageOwner): string {
  if (owner.userId.length === 0) throw new Error('Assistant user ID must not be empty');
  const roomId = parseRoomId(owner.roomId);
  return `${STORAGE_KEY_PREFIX}${owner.gameType}:${encodeURIComponent(owner.userId)}:${encodeURIComponent(roomId)}`;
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

function decodeStoredMessages(
  raw: string,
): { readonly messages: AssistantMessage[] } | DiscardedEntry {
  const json = parseStoredJson(raw);
  if (!('value' in json)) return json;
  const parsed = storedAssistantMessagesSchema.safeParse(json.value);
  if (!parsed.success) return { kind: 'invalid_schema', issues: summarizeIssues(parsed.error) };
  if (hasDuplicateIds(parsed.data.messages)) {
    return { kind: 'duplicate_id', issues: 'messages: duplicate id' };
  }
  return { messages: parsed.data.messages };
}

/** The room's conversation; a corrupt or outdated entry is discarded (`discardableEntry.ts`). */
export function readAssistantMessages(owner: AssistantStorageOwner): AssistantMessage[] {
  const key = getStorageKey(owner);
  const raw = storage.getString(key);
  if (raw === undefined) return [];
  const decoded = decodeStoredMessages(raw);
  if ('messages' in decoded) return decoded.messages;
  discardStoredEntry(key, 'Stored assistant messages discarded', decoded, {
    gameType: owner.gameType,
    roomId: owner.roomId,
  });
  return [];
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
