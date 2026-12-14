/** Werewolf-owned D1 table definitions imported directly by Werewolf persistence. */

import { sql } from 'drizzle-orm';
import { check, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { users } from '../../features/account/dbSchema';

/**
 * Werewolf camp counts settled before game_settlement_results existed, frozen once per user.
 * Never written after migration 0106; the physical table is WITHOUT ROWID (see that migration).
 */
export const werewolfLegacyCampCounts = sqliteTable(
  'werewolf_legacy_camp_counts',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    wolfCount: integer('wolf_count').notNull(),
    godCount: integer('god_count').notNull(),
    villagerCount: integer('villager_count').notNull(),
    thirdCount: integer('third_count').notNull(),
  },
  (table) => [
    check(
      'werewolf_legacy_camp_counts_nonnegative',
      sql`${table.wolfCount} >= 0 AND ${table.godCount} >= 0 AND ${table.villagerCount} >= 0 AND ${table.thirdCount} >= 0`,
    ),
  ],
);

/**
 * Exact per-player rewards committed for an at-least-once Werewolf ended effect.
 *
 * Also the only source of Werewolf public camp statistics (with werewolfLegacyCampCounts):
 * `camp` and `settled_at` (ISO 8601 from toISOString, compared as strings against the visibility
 * cutoff) are counted directly. Any change that deletes or trims these rows must first fold the
 * deleted rows' camp counts into werewolf_legacy_camp_counts, or public statistics silently drop.
 */
export const gameSettlementResults = sqliteTable(
  'game_settlement_results',
  {
    effectId: text('effect_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    roomCode: text('room_code').notNull(),
    participantFingerprint: text('participant_fingerprint').notNull(),
    camp: text('camp').notNull(),
    previousXp: integer('previous_xp').notNull(),
    xpEarned: integer('xp_earned').notNull(),
    newXp: integer('new_xp').notNull(),
    previousLevel: integer('previous_level').notNull(),
    newLevel: integer('new_level').notNull(),
    /** Frozen ticket-era columns: pack-era rows write 0. */
    normalDrawsEarned: integer('normal_draws_earned').notNull(),
    goldenDrawsEarned: integer('golden_draws_earned').notNull(),
    normalPacksEarned: integer('normal_packs_earned').notNull().default(0),
    goldenPacksEarned: integer('golden_packs_earned').notNull().default(0),
    statsApplied: integer('stats_applied').notNull().default(0),
    settledAt: text('settled_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.effectId, table.userId] }),
    index('idx_game_settlement_results_user_settled').on(table.userId, table.settledAt),
  ],
);
