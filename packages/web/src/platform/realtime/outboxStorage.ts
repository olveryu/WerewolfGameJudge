/**
 * outboxStorage — persistence for durable room commands.
 *
 * One storage entry per durable command that has not received a server decision, keyed by its
 * command ID. Every tab and WeChat web-view of one origin shares the same `localStorage`, which has
 * no transactions: a single shared document would lose a record whenever two contexts read-modify-
 * write it in turn, so each context only ever writes the entries of its own commands. Records are
 * partitioned by (roomId, userId) at read time. An entry this build cannot read is reported through
 * `onUnreadable` and dropped on its own: the server's command receipts remain the authority, and a
 * corrupt local cache must not lock the device out of every room. A record whose command or seat
 * the gateway would refuse counts as unreadable: sending it closes the socket with 1002, which is
 * terminal, and the record would survive to repeat that on every later entry.
 */
import { canonicalJson } from '@game-judge/game-engine/platform/protocol/canonicalJson';
import {
  commandIdSchema,
  controlledSeatSchema,
  roomCommandPayloadSchema,
} from '@game-judge/game-engine/platform/realtime/protocol';
import type { z } from 'zod';

import {
  LEGACY_ROOM_COMMAND_OUTBOX_KEY,
  ROOM_COMMAND_OUTBOX_KEY_PREFIX,
} from '@/config/storageKeys';

export interface DurableCommandRecord {
  readonly roomCode: string;
  readonly roomId: string;
  readonly userId: string;
  readonly commandId: string;
  readonly command: object;
  readonly controlledSeat: number | null;
  readonly label: string;
  readonly createdAtMs: number;
}

export interface OutboxStorage {
  load(roomId: string, userId: string): readonly DurableCommandRecord[];
  save(record: DurableCommandRecord): void;
  remove(commandId: string): void;
  /** Drop every record of one room instance and user; returns how many were dropped. */
  discard(roomId: string, userId: string): number;
}

export interface KeyValueStorage {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** Every stored key starting with `prefix`. */
  keys(prefix: string): readonly string[];
}

/** Durable intents older than this are stale by construction (rooms expire after 24h). */
const RETENTION_MS = 24 * 60 * 60 * 1_000;
/** Device-wide, across rooms and users; a cross-tab race may overshoot it by a few records. */
const MAX_RECORDS = 50;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Outbox record ${field} must be a non-empty string`);
  }
  return value;
}

function requireInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`Outbox record ${field} must be an integer`);
  }
  return value;
}

function requireWire<T>(schema: z.ZodType<T>, value: unknown, field: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`Outbox record ${field} violates the wire contract`, { cause: result.error });
  }
  return result.data;
}

function parseRecord(value: unknown): DurableCommandRecord {
  if (!isRecord(value)) throw new Error('Outbox record must be an object');
  const keys = Object.keys(value).sort().join(',');
  if (keys !== 'command,commandId,controlledSeat,createdAtMs,label,roomCode,roomId,userId') {
    throw new Error(`Outbox record has unexpected fields: ${keys}`);
  }
  return {
    roomCode: requireString(value.roomCode, 'roomCode'),
    roomId: requireString(value.roomId, 'roomId'),
    userId: requireString(value.userId, 'userId'),
    commandId: requireWire(commandIdSchema, value.commandId, 'commandId'),
    command: requireWire(roomCommandPayloadSchema, value.command, 'command'),
    controlledSeat: requireWire(controlledSeatSchema, value.controlledSeat, 'controlledSeat'),
    label: requireString(value.label, 'label'),
    createdAtMs: requireInteger(value.createdAtMs, 'createdAtMs'),
  };
}

/** Command IDs are free-form up to 200 characters; storage keys must not contain `\\`. */
function recordKey(commandId: string): string {
  return `${ROOM_COMMAND_OUTBOX_KEY_PREFIX}${encodeURIComponent(commandId)}`;
}

export function createOutboxStorage(
  storage: KeyValueStorage,
  now: () => number,
  onUnreadable: (error: Error) => void,
): OutboxStorage {
  // The pre-per-command single document cannot be merged safely with entries written by other tabs.
  storage.remove(LEGACY_ROOM_COMMAND_OUTBOX_KEY);

  function parseEntry(key: string, raw: string): DurableCommandRecord {
    const record = parseRecord(JSON.parse(raw));
    if (key !== recordKey(record.commandId)) {
      throw new Error(`Outbox entry ${key} holds command ${record.commandId}`);
    }
    return record;
  }

  function reportUnreadable(error: unknown): void {
    onUnreadable(
      error instanceof Error
        ? error
        : new Error('Reading the outbox threw a non-Error value', { cause: error }),
    );
  }

  function read(): readonly DurableCommandRecord[] {
    const cutoff = now() - RETENTION_MS;
    const records: DurableCommandRecord[] = [];
    for (const key of storage.keys(ROOM_COMMAND_OUTBOX_KEY_PREFIX)) {
      const raw = storage.getString(key);
      // Another tab settled the command between listing and reading.
      if (raw === undefined) continue;
      let record: DurableCommandRecord;
      try {
        record = parseEntry(key, raw);
      } catch (error) {
        storage.remove(key);
        reportUnreadable(error);
        continue;
      }
      if (record.createdAtMs < cutoff) {
        storage.remove(key);
        continue;
      }
      records.push(record);
    }
    return records;
  }

  function removeWhere(predicate: (record: DurableCommandRecord) => boolean): number {
    const doomed = read().filter(predicate);
    for (const record of doomed) storage.remove(recordKey(record.commandId));
    return doomed.length;
  }

  return {
    load: (roomId, userId) =>
      read()
        .filter((record) => record.roomId === roomId && record.userId === userId)
        .sort((a, b) => a.createdAtMs - b.createdAtMs),
    save: (record) => {
      const records = read();
      if (records.some((existing) => existing.commandId === record.commandId)) {
        throw new Error(`[FAIL-FAST] Outbox already holds command ${record.commandId}`);
      }
      if (records.length >= MAX_RECORDS) {
        throw new Error(`[FAIL-FAST] Outbox holds ${MAX_RECORDS} undecided commands`);
      }
      storage.set(recordKey(record.commandId), canonicalJson(record));
    },
    remove: (commandId) => {
      storage.remove(recordKey(commandId));
    },
    discard: (roomId, userId) =>
      removeWhere((record) => record.roomId === roomId && record.userId === userId),
  };
}
