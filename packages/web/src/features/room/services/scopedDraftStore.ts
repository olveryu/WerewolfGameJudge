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
 *
 * The read is pure (it runs in `useScopedDraft`'s render); it returns the
 * removal as `discard`, which the hook runs in an Effect. A write of a
 * value the schema rejects is a bug: logged and thrown.
 */

import { z } from 'zod';

import {
  decodeWithSchema,
  loadDiscardableEntry,
  summarizeIssues,
} from '@/services/infra/discardableEntry';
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

export interface LoadedScopedDraft<T> {
  readonly value: T;
  /** Removes a stale or discarded slot (a discarded one is logged); run it in an Effect. */
  readonly discard: (() => void) | null;
}

function envelopeSchema<T>(schema: z.ZodType<T>) {
  return z.strictObject({
    version: z.literal(ENVELOPE_VERSION),
    scopeKey: z.string(),
    value: schema,
  });
}

/** The slot's draft for `scopeKey`, or `initial` when there is none, it is stale or discarded. */
export function readScopedDraft<T>(
  draftStorage: ScopedDraftStorage,
  slot: ScopedDraftSlot,
  scopeKey: string,
  initial: T,
  schema: z.ZodType<T>,
): LoadedScopedDraft<T> {
  const storageKey = scopedDraftStorageKey(slot);
  const decoder = envelopeSchema(schema);
  const loaded = loadDiscardableEntry({
    storage: draftStorage,
    key: storageKey,
    decode: (json) => decodeWithSchema(decoder, json),
    logger: draftLog,
    message: 'Stored scoped draft discarded',
    fields: { namespace: slot.namespace, roomId: slot.roomId },
  });
  if (loaded.stored === null) return { value: initial, discard: loaded.discard };
  if (loaded.stored.value.scopeKey !== scopeKey) {
    return { value: initial, discard: () => draftStorage.remove(storageKey) };
  }
  return { value: loaded.stored.value.value, discard: null };
}

/** Writes the draft for `scopeKey`; a value the schema rejects is a bug and fails fast. */
export function writeScopedDraft<T>(
  draftStorage: ScopedDraftStorage,
  slot: ScopedDraftSlot,
  scopeKey: string,
  value: T,
  schema: z.ZodType<T>,
): void {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const message = 'Scoped draft to persist is invalid';
    const issues = summarizeIssues(parsed.error);
    draftLog.error(message, {
      namespace: slot.namespace,
      roomId: slot.roomId,
      reason: 'draft_write_failed',
      issues,
    });
    throw new Error(`[FAIL-FAST] ${message}: ${issues}`);
  }
  draftStorage.set(
    scopedDraftStorageKey(slot),
    JSON.stringify({ version: ENVELOPE_VERSION, scopeKey, value: parsed.data }),
  );
}
