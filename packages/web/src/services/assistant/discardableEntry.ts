/**
 * Reading a discardable assistant entry (the bubble position, a room's conversation).
 *
 * These are UI state the app can lose: a corrupt or outdated entry (not JSON, a schema or version
 * mismatch, duplicate message IDs) is logged, removed and read as the default, the way TanStack
 * Query's persister removes a client it cannot restore and Zustand's persist keeps its defaults.
 * Writing is different: the app writes only valid values, so an invalid write is a bug and fails
 * fast. A record the app must not lose (`GachaOperationStore`) still throws on a bad read.
 */

import type { z } from 'zod';

import { storage } from '@/services/infra/localStorage';
import { log } from '@/utils/logger';

const entryLog = log.extend('Assistant');

/** Why a stored entry was discarded; `issues` names paths and codes only, never stored text. */
export interface DiscardedEntry {
  readonly kind: 'invalid_json' | 'invalid_schema' | 'duplicate_id';
  readonly issues: string;
}

/** The issue paths and codes of a failed parse, without the values (no chat text in logs). */
export function summarizeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.code}`)
    .join('; ');
}

/** The parsed entry, or `invalid_json`; the parse error is dropped (its text quotes the entry). */
export function parseStoredJson(raw: string): { readonly value: unknown } | DiscardedEntry {
  try {
    return { value: JSON.parse(raw) };
  } catch {
    return { kind: 'invalid_json', issues: 'not JSON' };
  }
}

/** Log the discarded entry with its scope, then remove it so the next read starts clean. */
export function discardStoredEntry(
  key: string,
  message: string,
  discarded: DiscardedEntry,
  fields: Readonly<Record<string, string>>,
): void {
  entryLog.error(message, {
    ...fields,
    reason: 'stored_entry_discarded',
    kind: discarded.kind,
    issues: discarded.issues,
  });
  storage.remove(key);
}
