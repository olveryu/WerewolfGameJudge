/**
 * Durable Object SQLite schema for one room: current structure only, no migration chain.
 *
 * Storage with mismatched tables or columns is discarded on wake. Game state is parsed directly
 * by its current codec; there is no per-game version or migration path.
 */

const ROOM_STATE_COLUMNS = [
  'id',
  'creation_id',
  'initialization_json',
  'game_type',
  'game_state',
  'revision',
  'created_at',
  'updated_at',
] as const;

const COMMAND_RECEIPT_COLUMNS = [
  'command_id',
  'game_type',
  'actor_kind',
  'actor_id',
  'controlled_seat',
  'command_type',
  'request_json',
  'random_seed',
  'decision_kind',
  'revision',
  'result_json',
  'created_at',
  'expires_at',
] as const;

const EFFECT_OUTBOX_COLUMNS = [
  'id',
  'origin_command_id',
  'scope',
  'game_type',
  'effect_type',
  'business_key',
  'payload_json',
  'status',
  'attempt_count',
  'available_at',
  'created_revision',
  'created_at',
  'last_error',
] as const;

const EFFECT_REPLAY_COLUMNS = [
  'id',
  'effect_id',
  'reason',
  'requested_by',
  'requested_at',
  'original_effect_json',
  'status',
  'completed_at',
  'last_error',
] as const;

const ROOM_TABLE_NAMES = [
  'room_state',
  'command_receipts',
  'effect_outbox',
  'effect_replays',
] as const;

interface ColumnInfoRow extends Record<string, SqlStorageValue> {
  readonly name: SqlStorageValue;
}

interface TableNameRow extends Record<string, SqlStorageValue> {
  readonly name: SqlStorageValue;
}

export type RoomStorageInitialization = 'created' | 'current' | 'discarded' | 'retired';

// Pre-cutover rooms have the same SQLite columns but no format marker.
const FORMAT_KEY = 'room.format';
const ROOM_FORMAT = 1;

function createCurrentStorage(storage: DurableObjectStorage): void {
  storage.transactionSync(() => {
    createSchema(storage.sql);
    storage.kv.put(FORMAT_KEY, ROOM_FORMAT);
  });
}

function readColumnNames(sql: SqlStorage, table: string): string[] {
  return sql
    .exec<ColumnInfoRow>(`PRAGMA table_info(${table})`)
    .toArray()
    .map((row, index) => {
      if (typeof row.name !== 'string') {
        throw new Error(`${table} column ${index} has an invalid name`);
      }
      return row.name;
    });
}

function hasExactColumns(sql: SqlStorage, table: string, expected: readonly string[]): boolean {
  const actual = readColumnNames(sql, table);
  return actual.length === expected.length && expected.every((column) => actual.includes(column));
}

function readUserTableNames(sql: SqlStorage): string[] {
  return sql
    .exec<TableNameRow>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
    )
    .toArray()
    .map((row) => {
      if (typeof row.name !== 'string') throw new Error('sqlite_master returned a non-string name');
      return row.name;
    });
}

function createSchema(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE room_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      creation_id TEXT NOT NULL UNIQUE CHECK (length(creation_id) BETWEEN 1 AND 128),
      initialization_json TEXT NOT NULL
        CHECK (json_valid(initialization_json) AND json_type(initialization_json) = 'object'),
      game_type TEXT NOT NULL CHECK (length(game_type) > 0),
      game_state TEXT NOT NULL
        CHECK (json_valid(game_state) AND json_type(game_state) = 'object'),
      revision INTEGER NOT NULL CHECK (revision > 0),
      created_at INTEGER NOT NULL CHECK (created_at >= 0),
      updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
    ) STRICT;

    CREATE TABLE command_receipts (
      command_id TEXT PRIMARY KEY CHECK (length(command_id) BETWEEN 1 AND 200),
      game_type TEXT NOT NULL CHECK (length(game_type) > 0),
      actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'system')),
      actor_id TEXT NOT NULL CHECK (length(actor_id) > 0),
      controlled_seat INTEGER,
      command_type TEXT NOT NULL CHECK (length(command_type) > 0),
      request_json TEXT NOT NULL CHECK (json_valid(request_json)),
      random_seed TEXT NOT NULL CHECK (length(random_seed) > 0),
      decision_kind TEXT NOT NULL CHECK (decision_kind IN ('committed', 'rejected')),
      revision INTEGER NOT NULL CHECK (revision > 0),
      result_json TEXT NOT NULL CHECK (json_valid(result_json)),
      created_at INTEGER NOT NULL CHECK (created_at >= 0),
      expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
      CHECK (
        controlled_seat IS NULL OR
        (actor_kind = 'user' AND controlled_seat >= 0)
      )
    ) STRICT;
    CREATE INDEX command_receipts_expiry_idx
      ON command_receipts(expires_at, command_id);

    CREATE TABLE effect_outbox (
      id TEXT PRIMARY KEY CHECK (length(id) > 0),
      origin_command_id TEXT NOT NULL CHECK (length(origin_command_id) > 0),
      scope TEXT NOT NULL CHECK (scope IN ('platform', 'game')),
      game_type TEXT NOT NULL CHECK (length(game_type) > 0),
      effect_type TEXT NOT NULL CHECK (length(effect_type) > 0),
      business_key TEXT NOT NULL CHECK (length(business_key) > 0),
      payload_json TEXT NOT NULL CHECK (json_valid(payload_json)),
      status TEXT NOT NULL CHECK (status IN ('pending', 'failed')),
      attempt_count INTEGER NOT NULL CHECK (attempt_count >= 0),
      available_at INTEGER NOT NULL CHECK (available_at >= 0),
      created_revision INTEGER NOT NULL CHECK (created_revision > 0),
      created_at INTEGER NOT NULL CHECK (created_at >= 0),
      last_error TEXT,
      UNIQUE (scope, game_type, effect_type, business_key)
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX effect_outbox_pending_idx
      ON effect_outbox(available_at, created_at, id)
      WHERE status = 'pending';

    CREATE TABLE effect_replays (
      id TEXT PRIMARY KEY,
      effect_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      requested_at INTEGER NOT NULL,
      original_effect_json TEXT NOT NULL CHECK (json_valid(original_effect_json)),
      status TEXT NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
      completed_at INTEGER,
      last_error TEXT
    ) STRICT;
    CREATE UNIQUE INDEX effect_replays_pending_idx
      ON effect_replays(effect_id) WHERE status = 'pending';
  `);
}

function isCurrentSchema(sql: SqlStorage): boolean {
  const actualTableNames = readUserTableNames(sql);
  const tablesMatch =
    actualTableNames.length === ROOM_TABLE_NAMES.length &&
    ROOM_TABLE_NAMES.every((tableName) => actualTableNames.includes(tableName));
  if (!tablesMatch) return false;

  return (
    hasExactColumns(sql, 'room_state', ROOM_STATE_COLUMNS) &&
    hasExactColumns(sql, 'command_receipts', COMMAND_RECEIPT_COLUMNS) &&
    hasExactColumns(sql, 'effect_outbox', EFFECT_OUTBOX_COLUMNS) &&
    hasExactColumns(sql, 'effect_replays', EFFECT_REPLAY_COLUMNS)
  );
}

/**
 * Create the current schema on empty storage, validate it when current, or discard everything
 * (including any alarm) when the stored table names or columns do not match.
 */
export async function initializeRoomStorage(
  storage: DurableObjectStorage,
): Promise<RoomStorageInitialization> {
  const sql = storage.sql;
  const tableNames = readUserTableNames(sql);
  if (tableNames.length === 0) {
    createCurrentStorage(storage);
    return 'created';
  }

  if (isCurrentSchema(sql)) {
    const format = storage.kv.get(FORMAT_KEY);
    if (format === undefined) return 'retired';
    if (format !== ROOM_FORMAT) throw new Error('Unsupported room format marker');
    return 'current';
  }
  await storage.deleteAll();
  createCurrentStorage(storage);
  return 'discarded';
}
