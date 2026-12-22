/**
 * Reading a discardable stored entry: UI state the app can lose (room drafts, the assistant bubble
 * position, a room's assistant conversation).
 *
 * A corrupt or outdated entry (not JSON, a schema or version mismatch, a rule the decoder checks
 * such as unique message IDs) reads as absent and is then logged and removed, so the next read
 * starts clean — the way TanStack Query's persister removes a client it cannot restore and
 * Zustand's persist keeps its defaults. The log names the entry's scope and the failing paths and
 * codes, never the stored text. Writing is different: the app writes only valid values, so an
 * invalid write is a bug and the writer fails fast. A record the app must not lose
 * (`GachaOperationStore`) does not use this and throws on a bad read.
 *
 * Reading and discarding are two steps because every reader runs during a React render (a
 * `useMemo` or a `useState` initializer), and render must be pure (react.dev, "Components and
 * Hooks must be pure"; the repo builds with the React Compiler). `loadDiscardableEntry` only
 * reads and decodes; the `discard` it returns logs and removes the entry, and the caller runs it
 * in an Effect.
 *
 * The discard is a compare-and-delete: it acts only while the key still holds the exact string
 * that was read. Between the render that read the entry and the Effect that discards it, the app
 * may already have written a new value under the same key (the bubble saves its position in the
 * pointerup handler, which can run before the mount Effect is flushed); that write has replaced
 * the bad entry, so there is nothing left to discard and deleting would lose the user's new
 * value. The same comparison makes Strict Mode's replayed mount Effect a no-op, so a discard is
 * logged once in development and in production.
 *
 * This is the only implementation of the rule (packages/web/AGENTS.md, Layer boundaries).
 */

import type { z } from 'zod';

import type { Logger } from '@/utils/logger';

/** The storage a discardable entry lives in (`platform/storage/localStorage`, or a test double). */
export interface DiscardableEntryStorage {
  getString(key: string): string | undefined;
  remove(key: string): void;
}

/** Why a stored entry was discarded; `issues` names paths and codes only, never stored text. */
export interface DiscardedEntry {
  readonly kind: 'invalid_json' | 'invalid_schema' | 'duplicate_id';
  readonly issues: string;
}

/**
 * An entry that is valid but no longer the caller's (a draft written for another scope): the
 * normal end of an entry, removed without a log.
 */
export interface StaleEntry {
  readonly kind: 'stale';
}

/** A decoder's verdict on the parsed JSON: the value, or why the entry is discarded. */
export type EntryDecoding<T> = { readonly value: T } | DiscardedEntry | StaleEntry;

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

export interface DiscardableEntryLoad<T> {
  /** The stored value, or null when there is none or it is to be discarded. */
  readonly stored: { readonly value: T } | null;
  /**
   * Removes a bad or stale entry (a bad one is logged) if the key still holds the string that was
   * read; null when there is nothing to discard. Run it in an Effect. Returns whether it removed a
   * bad entry, for a caller that tells the user what was lost.
   */
  readonly discard: (() => boolean) | null;
}

/**
 * Reads and decodes the entry without side effects. The caller reads `stored === null` as its
 * default and runs `discard` (when set) outside render.
 */
export function loadDiscardableEntry<T>(read: DiscardableEntryRead<T>): DiscardableEntryLoad<T> {
  const raw = read.storage.getString(read.key);
  if (raw === undefined) return { stored: null, discard: null };
  const json = parseStoredJson(raw);
  const decoded = 'value' in json ? read.decode(json.value) : json;
  if ('value' in decoded) return { stored: decoded, discard: null };
  return {
    stored: null,
    discard: () => {
      // Compare-and-delete (see the module comment): a newer write has replaced what was read.
      if (read.storage.getString(read.key) !== raw) return false;
      if (decoded.kind !== 'stale') {
        read.logger.error(read.message, {
          ...read.fields,
          reason: 'stored_entry_discarded',
          kind: decoded.kind,
          issues: decoded.issues,
        });
      }
      read.storage.remove(read.key);
      return decoded.kind !== 'stale';
    },
  };
}
