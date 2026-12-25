# API Worker

Paths below are relative to `packages/api-worker/src/`. Start with `index.ts` for Hono routes, `app/GameRoom.ts` for room authority and the package's `wrangler.toml` for bindings, limits and required secrets. Do not copy secret values into code, logs or output.

## HTTP and modules

- Keep route groups with their owner under `features/`, `games/` or `platform/`. Project game routes from `WORKER_GAME_CATALOG`: one module per `GAME_TYPES` entry in order.
- Read identity from `requireAuth` (`c.var.userId`, `c.var.isAnonymous`). Validate bodies via `jsonBody(schema)` with `z.strictObject`. Permissive objects are for allowlisted external provider payloads only.
- Keep validation failures on HTTP 400 with `VALIDATION_ERROR` and detail. Use `callDurableObject` for retryable/overload mapping and central error handling for translation. Log through `platform/observability/logger.ts`.
- Use `createAssistantRoute` and the engine request schema. Build prompts in the game's Worker module; do not accept system messages from history. Keep the per-user `AI_ASSISTANT_LIMITER`.
- Upgrade realtime connections to the room stub. Use the engine's shared protocol and `isKeepaliveStale`, not a gateway-specific timeout.

## Room storage is not D1

- Keep authority, receipts, outbox and replays in Durable Object SQLite via the storage SQL API. D1 `rooms` is directory and saga metadata only.
- On wake recreate storage only for mismatched tables or columns. Check the DO KV `room.format` marker before decoding matching tables: retire unmarked instances without migrating their state or receipts. Reject invalid markers and current-format codec errors.
- Insert effects in the command transaction. Deduplicate by `(scope, game_type, effect_type, business_key)`. Preserve the single alarm, backoff and delivery watchdog. Use `features/admin/effectRecovery.ts` only for permitted game replays (`canReplayFailedEffect`). Normal stale expiry may discard failed rows; on incompatible retirement expire only verified room-only actions, including failed ones. Preserve external and unknown failures and replay audits. See [outbox recovery](../../docs/outbox-recovery.md).

## D1 queries

- Use schema-free `createDb` with Drizzle. Declare each typed table once in its owner's `dbSchema.ts`; do not generate schemas for raw-SQL-only tables.
- Write uppercase SQL keywords. Use only literal `LIKE`/`GLOB` operands of at most **50 bytes**, including in migration CHECKs. D1 can accept a schema then reject its first insert.
- Do not use `like()`, `glob()`, Drizzle `like`/`ilike`, Drizzle namespace imports or computed patterns. For user substrings use `containsIgnoringAsciiCase` in `platform/storage/substringSearch.ts`; use `instr` or `trim` for character checks.
- Examine filters, joins, ordering, indexes and frequency including retries and scheduled jobs. For growing tables or frequent queries, test justified budgets on small and larger migrated datasets via `test/rowCountingDb.ts`. Check query plans as needed.
- Compare read savings against index construction and ongoing write amplification. Measure critical `rows_written`, state unknowns and verify production usage after deployment. Local numbers are not billing data.

## Catalog data

- Use foreign keys to lookup tables, not list CHECKs. Mirror `GAME_TYPES` in `game_types` in order and `GAME_WORD_GAMES` in `word_games`. Keep key-shape CHECKs aligned with engine `platform/protocol/catalogIds.ts`.
- Register a game with its `game_types` row. Add `word_games` and initial `word_categories` only with the supply implementation and `GAME_WORD_GAMES` change.
- After seeding, manage categories only through `platform/wordSupply/categories.ts`. D1 owns the list; IDs are immutable. Audit each operation in the same batch and each committed submission merge chunk. Repoint all references before deleting a merged source. Preserve audience re-filing triggers.

## D1 migration checklist

### Before writing

1. Inspect the schema produced by the full chain. Review generated SQL too; do not copy a previous migration as a template.
2. Applied files are immutable. For a merged but unapplied file, get approval before deleting and replacing it under a new name. Edit branch-only migrations in place.
3. Use hand-written Wrangler SQL and record SHA-256 in `contracts/d1MigrationManifest.json` in Wrangler order. Review pending migrations together; minimize rebuilds and index only final tables.

### Rebuilding or moving data

1. Use `PRAGMA defer_foreign_keys = true;` only when needed. Do not reset it to false: that can discard unresolved violations.
2. Drop referencing triggers first. Rebuild the parent and **all** foreign-key descendants in one file, with child `_next` tables referencing parent `_next` tables. Dropping a parent can cascade deletes even under deferral.
3. Copy generated-column tables with explicit column lists. Restore referencing triggers verbatim. Compare indexes, constraints and triggers; document intentional removals. Register critical word-supply index prefixes in `wordSupplyIndexes.contract.test.ts` and retain query budgets.
4. Before merge, rehearse pending migrations in Wrangler order on an authorized copy of production data, never on the live database. Use read-only export. Require empty `PRAGMA foreign_key_check`, successful `PRAGMA integrity_check` and explained per-table count differences.
5. Record results and copied row counts in the PR. Do not keep replay tests for individual applied migrations; test behavior on the migrated schema.

### Before merge

- Estimate one-time writes in the PR: copied rows × (1 + indexes per table), plus index builds and seeds. Include every pending migration on main; deployment applies them together.
- Respect the free-plan budget of 100,000 rows written per day, resetting at 00:00 UTC. Merge only in a freshly reset window with enough headroom. Hold other merges and bulk submissions, reviews or publishing until application is verified.
- Run relevant Worker Vitest tests in the Workers runtime, Worker typecheck and affected root contracts (`d1Catalog`, `d1MigrationRules`, `d1MigrationSetup`, `architecture`). Use local migration commands for development; do not run remote migrations as validation.
