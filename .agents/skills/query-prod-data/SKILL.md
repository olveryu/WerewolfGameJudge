---
name: query-prod-data
description: 'Read-only production lookups for users, rooms, participants or load timing. Not for mutations, live room state, role assignments or night actions.'
---

# Answer a production data question

Communicate in Chinese. Use only an authorized operator's authenticated environment. If access is missing, stop and report it. Hand interactive authentication to the operator. Do not request credentials, expose tokens or infer access from a local database.

## Select the source

State the exact fact, entity, time range and timezone. Verify each field against current migrations or the telemetry query implementation before use. If a field is not verified, stop rather than guessing.

- **D1:** consult [tables and columns](references/tables-and-columns.md). Resolve room identity first. Join participants by room ID, not room code or an inferred creation-time window. Directory metadata cannot prove live state.
- **Load timing:** consult [telemetry](references/telemetry.md). Use only its supported fields and query shape with the operator's authenticated request method. Do not put tokens or account identifiers in examples.

## Run one bounded read

Use one read-only `SELECT` per query. List only necessary columns; exclude credentials, hashes and unrelated personal data. Do not run writes, schema statements or migrations.

For D1, use SQLite `datetime()` in UTC, not interval syntax. Beijing time is UTC+8. From `packages/api-worker/` run `npx wrangler d1 execute werewolf-db --remote --command "<read-only SQL>"` after checking the target and filters.

## Report the evidence

Verify entity keys, joins and row count. Distinguish no rows from a failed request. For averages include grouping and sample weighting.
Report the question, redacted query, range and timezone conversion, row count, findings and limits. Do not retain sensitive output or claim room lifetime or recoverability from these sources.
