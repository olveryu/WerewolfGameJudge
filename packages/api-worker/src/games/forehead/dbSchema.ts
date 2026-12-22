import { sql } from 'drizzle-orm';
import { check, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { users } from '../../features/account/dbSchema';

/** @public 猜猜我是谁 cumulative totals over eligible completed games. */
export const foreheadUserStats = sqliteTable(
  'forehead_user_stats',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    gamesPlayed: integer('games_played').notNull(),
    solved: integer('solved').notNull(),
    wins: integer('wins').notNull(),
    asks: integer('asks').notNull(),
    mistakes: integer('mistakes').notNull(),
  },
  (table) => [
    check(
      'forehead_user_stats_games_played_check',
      sql`typeof(${table.gamesPlayed}) = 'integer' AND ${table.gamesPlayed} >= 0`,
    ),
    check(
      'forehead_user_stats_solved_check',
      sql`typeof(${table.solved}) = 'integer' AND ${table.solved} >= 0 AND ${table.solved} <= ${table.gamesPlayed}`,
    ),
    check(
      'forehead_user_stats_wins_check',
      sql`typeof(${table.wins}) = 'integer' AND ${table.wins} >= 0 AND ${table.wins} <= ${table.solved}`,
    ),
    check(
      'forehead_user_stats_asks_check',
      sql`typeof(${table.asks}) = 'integer' AND ${table.asks} >= 0`,
    ),
    check(
      'forehead_user_stats_mistakes_check',
      sql`typeof(${table.mistakes}) = 'integer' AND ${table.mistakes} >= 0`,
    ),
  ],
);
