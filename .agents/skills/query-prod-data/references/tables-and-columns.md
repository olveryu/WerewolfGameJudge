# Tables and columns

Source: the migration files in `packages/api-worker/migrations/`, read sequentially at drafting time. Only the tables and columns listed here may be named by this skill. If a needed table or column is not listed, verify it against the migrations first.

## users — 18 columns, verified

Base columns from `0001_init.sql` (10): `id`, `email`, `password_hash`, `display_name`, `avatar_url`, `custom_avatar_url`, `avatar_frame`, `is_anonymous`, `created_at`, `updated_at`.

Added by later migrations (8): `wechat_openid` (`0007`), `equipped_flair` (`0011`), `equipped_name_style` (`0012`), `last_country` and `last_colo` (`0014`), `equipped_effect` (`0018`), `equipped_seat_animation` (`0019`), `token_version` (`0020`).

Full list, in migration order:

```
id, email, password_hash, display_name, avatar_url, custom_avatar_url,
avatar_frame, is_anonymous, created_at, updated_at, wechat_openid,
equipped_flair, equipped_name_style, last_country, last_colo,
equipped_effect, equipped_seat_animation, token_version
```

Rules: never use a wildcard select on this table. `password_hash` is sensitive; never select it and never include it in output. List explicitly only the columns the question needs. The `last_country` / `last_colo` columns record the most recent values seen (`0014_add_geo_columns.sql`); do not present them as a verified current location.

## rooms — current shape, from the 0095 rebuild and 0106

```
id, code, game_type, host_user_id, creation_id, config_json, status,
failure_operation, last_error, reconciliation_attempt_count,
reconcile_after, delete_requested_by, created_at, updated_at
```

Notes: `game_type` references `game_types(id)` (no CHECK list since `0095_game_catalog_lookup.sql`). `code` is the four-digit room code. The host column is `host_user_id` (not an older `host_id` name from the initial schema). `status` is one of `creating`, `active`, `deleting`, `failed`. Filter lookups by `code` and, where the question needs it, by `game_type` and `status`.

## room_participants — exists; query it directly

Current shape (established by `0036_room_directory_saga.sql`, rebuilt with the same shape in `0088_remove_demo_game.sql` and `0095_game_catalog_lookup.sql`):

```
room_id, user_id, joined_at
PRIMARY KEY (room_id, user_id)
```

`room_id` references `rooms(id)`; `user_id` references `users(id)`; both foreign keys cascade on delete. Join to `rooms` on `room_participants.room_id = rooms.id`, and to `users` on `room_participants.user_id = users.id`.

### Deleted query (do not use)

The previous version of this skill stated that room participants are not stored and offered a query inferring participants from users created within a time window around a room's creation. Do not use that inference query. The replacement query is:

```sql
SELECT u.id, u.display_name, u.last_country, u.last_colo, rp.joined_at
FROM room_participants rp
JOIN users u ON rp.user_id = u.id
JOIN rooms r ON rp.room_id = r.id
WHERE r.code = '{ROOM_CODE}'
ORDER BY rp.joined_at
```

### Old shape warning

The original participants table (`0024_room_participants.sql`) was keyed by `room_code`, not `room_id`. That shape was replaced in `0036`. Do not write queries against `room_code` on the current table; the column does not exist there. If a historical question needs the pre-0036 shape, say so explicitly and verify the migration range before querying.

## Other tables named by this skill (verified columns only)

| Table                         | Verified columns / facts                                                                                                                                                                                                               | Migration                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `user_stats`                  | Has a `user_id` foreign key to `users`. Other columns are not listed here; read the migration before selecting them.                                                                                                                   | `0025_cascade_user_fks.sql`                                  |
| `refresh_tokens`              | Has a `user_id` foreign key to `users`. Other columns are not listed here; read the migration before selecting them.                                                                                                                   | `0020_auth_refresh_tokens.sql`                               |
| `login_attempts`              | `email_hash`, `attempted_at`. No IP column exists in this table.                                                                                                                                                                       | `0005_login_attempts.sql`                                    |
| `password_reset_tokens`       | `id`, `user_id`, `token_hash`, `expires_at`, `used`, `created_at`.                                                                                                                                                                     | `0003_password_reset.sql`                                    |
| `room_game_starts`            | `room_id`, `started_revision`, `started_at`; primary key `(room_id, started_revision)`, `WITHOUT ROWID`. One row per game start; the admin room list counts it.                                                                        | `0106_settlement_and_game_start_single_source.sql` (rebuild) |
| `werewolf_legacy_camp_counts` | `user_id`, `wolf_count`, `god_count`, `villager_count`, `third_count`. Frozen per-user camp counts from before `game_settlement_results`; never written after 0106. Werewolf public camp stats add these to `game_settlement_results`. | `0106_settlement_and_game_start_single_source.sql`           |
| `game_types`                  | `id`, `sort_order`. The game list; a projection of `GAME_TYPES` (one row per game, code order).                                                                                                                                        | `0095_game_catalog_lookup.sql`                               |
| `word_games`                  | `game`. Games that own a word library; each references `game_types(id)`.                                                                                                                                                               | `0095_game_catalog_lookup.sql`                               |
| `word_categories`             | `game`, `id`, `name`, `sort_order`; primary key `(game, id)`. Word categories per word game, with display names; a projection of the engine category catalogs.                                                                         | `0095_game_catalog_lookup.sql`                               |

For `user_stats` and `refresh_tokens`, list the columns needed after reading the defining migration. Do not select token material.

## Room and host lookup

```sql
SELECT r.id, r.code, r.game_type, r.status, r.created_at,
       u.id AS host_id, u.display_name, u.last_country, u.last_colo
FROM rooms r
JOIN users u ON r.host_user_id = u.id
WHERE r.code = '{ROOM_CODE}'
```

## What is not documented here

- Realtime room state, role assignments, and night actions: not in these tables, not documented by this skill.
- Any claim about the room authority store's lifetime, recycling, or data loss: not stated here.
- `fib_word_progress` and `fib_word_exposures` no longer exist (dropped by `0095_game_catalog_lookup.sql`); do not query them.
- Tables beyond the list above: the database has more tables (word supply, rewards, feedback, inbox, and others). They are not listed because this skill's questions do not need them and their columns were not verified for this rewrite. Read the migrations before naming any of them.
