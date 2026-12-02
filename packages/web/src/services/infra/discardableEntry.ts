/**
 * Reading a discardable stored entry: UI state the app can lose (room drafts, the assistant bubble
 * position, a room's assistant conversation).
 *
 * A corrupt or outdated entry (not JSON, a schema or version mismatch, a rule the decoder checks
 * such as unique message IDs) is logged, removed and read as absent, so the next read starts
 * clean — the way TanStack Query's persister removes a client it cannot restore and Zustand's
 * persist keeps its defaults. The log names the entry's scope and the failing paths and codes,
 * never the stored text. Writing is different: the app writes only valid values, so an invalid
 * write is a bug and the writer fails fast. A record the app must not lose
 * (`GachaOperationStore`) does not use this and throws on a bad read.
 *
 * This is the only implementation of the rule (packages/web/AGENTS.md, Layer boundaries).
 */

import type { z } from 'zod';

import type { Logger } from '@/utils/logger';

/** The storage a discardable entry lives in (`services/infra/localStorage`, or a test double). */
export interface DiscardableEntryStorage {
  getString(key: string): string | undefined;
  remove(key: string): void;
}

/** Why a stored entry was discarded; `issues` names paths and codes only, never stored text. */
export interface DiscardedEntry {
  readonly kind: 'invalid_json' | 'invalid_schema' | 'duplicate_id';
  readonly issues: string;
}

/** A decoder's verdict on the parsed JSON: the value, or why the entry is discarded. */
export type EntryDecoding<T> = { readonly value: T } | DiscardedEntry;

/** The issue paths and codes of a failed parse, without the values (no stored text in logs). */
export function summarizeIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length === 0 ? '(root)' : issue.path.join('.')}: ${issue.code}`)
    .join('; ');
}

/** Decode with a schema: the parsed value, or `invalid_schema` with the failing paths and codes. */
export function decodeWithSchema<T>(schema: z.ZodType<T>, json: unknown): EntryDecoding<T> {
  const parsed = schema.safeParse(json);
  return parsed.success
    ? { value: parsed.data }
    : { kind: 'invalid_schema', issues: summarizeIssues(parsed.error) };
}

/** The parsed entry, or `invalid_json`; the parse error is dropped (its text quotes the entry). */
function parseStoredJson(raw: string): EntryDecoding<unknown> {
  try {
    return { value: JSON.parse(raw) };
  } catch {
    return { kind: 'invalid_json', issues: 'not JSON' };
  }
}

export interface DiscardableEntryRead<T> {
  readonly storage: DiscardableEntryStorage;
  readonly key: string;
  /** Turns the parsed JSON into the value, or names why the entry is discarded. */
  readonly decode: (json: unknown) => EntryDecoding<T>;
  /** The caller's module logger; a discard is logged at error level. */
  readonly logger: Logger;
  /** The log message, e.g. 'Stored assistant messages discarded'. */
  readonly message: string;
  /** The entry's scope for the log (game, room, draft family); never stored text. */
  readonly fields: Readonly<Record<string, string>>;
}

/**
 * The stored value, or null when there is none or it was discarded (logged, then removed so the
 * next read starts clean). The caller reads null as its default.
 */
export function readDiscardableEntry<T>(
  read: DiscardableEntryRead<T>,
): { readonly value: T } | null {
  const raw = read.storage.getString(read.key);
  if (raw === undefined) return null;
  const json = parseStoredJson(raw);
  const decoded = 'value' in json ? read.decode(json.value) : json;
  if ('value' in decoded) return decoded;
  read.logger.error(read.message, {
    ...read.fields,
    reason: 'stored_entry_discarded',
    kind: decoded.kind,
    issues: decoded.issues,
  });
  read.storage.remove(read.key);
  return null;
}
