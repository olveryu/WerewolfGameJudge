/**
 * outboxStorage — persistence for durable room commands.
 *
 * One storage entry per durable command that has not received a server decision, keyed by its
 * command ID. Every tab and WeChat web-view of one origin shares the same `localStorage`, which has
 * no transactions: a single shared document would lose a record whenever two contexts read-modify-
 * write it in turn, so each command has its own entry. Records are
 * partitioned by (roomId, userId) at read time. An entry this build cannot read is reported through
 * `onIssue` and excluded on its own: the server's command receipts remain the authority, and a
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
import { z } from 'zod';

import {
  LEGACY_ROOM_COMMAND_OUTBOX_KEY,
  ROOM_COMMAND_OUTBOX_KEY_PREFIX,
} from '@/config/storageKeys';

export interface DurableCommandRecord {
  readonly taskId?: string;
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
  retireDuplicate(record: DurableCommandRecord): void;
  /** Drop every record of one room instance and user; returns how many were dropped. */
  discard(roomId: string, userId: string, onFailure?: (error: Error) => void): number;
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

class InvalidRecord extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new InvalidRecord(`Outbox record ${field} must be a non-empty string`);
  }
  return value;
}

function requireInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new InvalidRecord(`Outbox record ${field} must be an integer`);
  }
  return value;
}

function requireWire<T>(schema: z.ZodType<T>, value: unknown, field: string): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new InvalidRecord(`Outbox record ${field} violates the wire contract`);
  }
  return result.data;
}

function parseRecord(value: unknown): DurableCommandRecord {
  if (!isRecord(value)) throw new InvalidRecord('Outbox record must be an object');
  const keys = Object.keys(value).sort().join(',');
  if (
    keys !== 'command,commandId,controlledSeat,createdAtMs,label,roomCode,roomId,userId' &&
    keys !== 'command,commandId,controlledSeat,createdAtMs,label,roomCode,roomId,taskId,userId'
  ) {
    throw new InvalidRecord('Outbox record has unexpected fields');
  }
  return {
    roomCode: requireString(value.roomCode, 'roomCode'),
    roomId: requireString(value.roomId, 'roomId'),
    userId: requireString(value.userId, 'userId'),
    commandId: requireWire(commandIdSchema, value.commandId, 'commandId'),
    command: requireWire(roomCommandPayloadSchema, value.command, 'command'),
    controlledSeat: requireWire(controlledSeatSchema, value.controlledSeat, 'controlledSeat'),
    label: requireString(value.label, 'label'),
    ...('taskId' in value ? { taskId: requireWire(z.uuidv4(), value.taskId, 'taskId') } : {}),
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
  onIssue: (error: Error) => void,
): OutboxStorage {
  // Only suppress repeat reports, never reads or subsequent cleanup attempts.
  let leftovers = new Map<string, string>();

  try {
    storage.remove(LEGACY_ROOM_COMMAND_OUTBOX_KEY);
  } catch (error) {
    onIssue(storageError('remove legacy', error));
  }

  function parseEntry(key: string, raw: string): DurableCommandRecord {
    const record = parseRecord(JSON.parse(raw));
    if (key !== recordKey(record.commandId)) {
      throw new InvalidRecord('Outbox entry holds command with mismatched ID');
    }
    return record;
  }

  function storageError(action: string, error: unknown): Error {
    const kind =
      error instanceof DOMException && ['SecurityError', 'QuotaExceededError'].includes(error.name)
        ? error.name
        : 'storage error';
    return new Error(`Failed to ${action} outbox entry (${kind})`);
  }

  function retireDuplicate(record: DurableCommandRecord): void {
    const key = recordKey(record.commandId);
    try {
      storage.remove(key);
      return;
    } catch (error) {
      onIssue(storageError('remove duplicate', error));
    }

    // If the winner is decided or expires first, the other ID has no matching receipt.
    // Recheck before expiring the loser in place. Web Storage has no compare-and-set.
    let action = 'reread duplicate';
    try {
      const raw = storage.getString(key);
      if (raw === undefined) return;
      if (canonicalJson(parseEntry(key, raw)) !== canonicalJson(record)) {
        throw new InvalidRecord('Duplicate outbox entry changed during recovery');
      }
      action = 'expire duplicate';
      storage.set(key, canonicalJson({ ...record, createdAtMs: 0 }));
    } catch (error) {
      const issue = error instanceof InvalidRecord ? error : storageError(action, error);
      onIssue(issue);
      throw issue;
    }
  }

  function read(): readonly DurableCommandRecord[] {
    const cutoff = now() - RETENTION_MS;
    const records: DurableCommandRecord[] = [];
    const remaining = new Map<string, string>();
    function exclude(key: string, reason: 'expired' | 'unreadable', parseError?: Error): void {
      const repeated = leftovers.get(key) === reason;
      if (!repeated && parseError) onIssue(parseError);
      try {
        storage.remove(key);
      } catch (error) {
        remaining.set(key, reason);
        if (!repeated) onIssue(storageError(`remove ${reason}`, error));
      }
    }
    for (const key of storage.keys(ROOM_COMMAND_OUTBOX_KEY_PREFIX)) {
      const raw = storage.getString(key);
      // Another tab settled the command between listing and reading.
      if (raw === undefined) continue;
      let record: DurableCommandRecord;
      try {
        record = parseEntry(key, raw);
      } catch (error) {
        // SyntaxError messages can quote the JSON input. Never forward them to telemetry.
        const issue = error instanceof InvalidRecord ? error : new Error('Invalid outbox JSON');
        exclude(key, 'unreadable', issue);
        continue;
      }
      if (record.createdAtMs < cutoff) {
        exclude(key, 'expired');
        continue;
      }
      records.push(record);
    }
    leftovers = remaining;
    return records;
  }

  return {
    load: (roomId, userId) =>
      read()
        .filter((record) => record.roomId === roomId && record.userId === userId)
        .sort((a, b) => {
          if (a.createdAtMs !== b.createdAtMs) return a.createdAtMs - b.createdAtMs;
          if (a.commandId === b.commandId) return 0;
          return a.commandId < b.commandId ? -1 : 1;
        }),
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
    retireDuplicate,
    discard: (roomId, userId, onFailure = onIssue) => {
      let discarded = 0;
      for (const record of read()) {
        if (record.roomId !== roomId || record.userId !== userId) continue;
        try {
          storage.remove(recordKey(record.commandId));
          discarded++;
        } catch (error) {
          onFailure(storageError('remove vanished room', error));
        }
      }
      return discarded;
    },
  };
}
