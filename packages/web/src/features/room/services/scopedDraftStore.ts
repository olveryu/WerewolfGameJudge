/**
 * Scoped draft slots — the storage side of `useScopedDraft`.
 *
 * One slot per (namespace, user, room) holds an envelope
 * `{ version, scopeKey, value }`. A read returns the value only for the
 * exact scope that wrote it. A slot written for another scope is stale —
 * the normal end of a draft — and is removed without a log. A slot that is
 * not this build's envelope or whose value fails the caller's schema is
 * discardable UI state gone bad: it is logged, removed and read as the
 * initial draft through the shared `services/infra/discardableEntry`, never
 * repaired — a draft is unconfirmed UI state.
 */

import { z } from 'zod';

import { decodeWithSchema, readDiscardableEntry } from '@/services/infra/discardableEntry';
import { storage } from '@/services/infra/localStorage';
import { log } from '@/utils/logger';

const draftLog = log.extend('ScopedDraft');

const STORAGE_KEY_PREFIX = '@room:draft:';
const ENVELOPE_VERSION = 1;

export interface ScopedDraftStorage {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export interface ScopedDraftSlot {
  readonly namespace: string;
  readonly userId: string;
  readonly roomId: string;
}

export const defaultScopedDraftStorage: ScopedDraftStorage = storage;

export function scopedDraftStorageKey({ namespace, userId, roomId }: ScopedDraftSlot): string {
  if (namespace.length === 0 || userId.length === 0 || roomId.length === 0) {
    throw new Error('[FAIL-FAST] Scoped draft namespace, user and room must be non-empty');
  }
  return `${STORAGE_KEY_PREFIX}${namespace}:${encodeURIComponent(userId)}:${encodeURIComponent(roomId)}`;
}

/** The slot's draft for `scopeKey`, or `initial` when there is none, it is stale or discarded. */
export function readScopedDraft<T>(
  draftStorage: ScopedDraftStorage,
  slot: ScopedDraftSlot,
  scopeKey: string,
  initial: T,
  schema: z.ZodType<T>,
): T {
  const storageKey = scopedDraftStorageKey(slot);
  const envelopeSchema = z.strictObject({
    version: z.literal(ENVELOPE_VERSION),
    scopeKey: z.string(),
    value: schema,
  });
  const stored = readDiscardableEntry({
    storage: draftStorage,
    key: storageKey,
    decode: (json) => decodeWithSchema(envelopeSchema, json),
    logger: draftLog,
    message: 'Stored scoped draft discarded',
    fields: { namespace: slot.namespace, roomId: slot.roomId },
  });
  if (stored === null) return initial;
  if (stored.value.scopeKey !== scopeKey) {
    draftStorage.remove(storageKey);
    return initial;
  }
  return stored.value.value;
}

export function writeScopedDraft<T>(
  draftStorage: ScopedDraftStorage,
  storageKey: string,
  scopeKey: string,
  value: T,
): void {
  draftStorage.set(storageKey, JSON.stringify({ version: ENVELOPE_VERSION, scopeKey, value }));
}
