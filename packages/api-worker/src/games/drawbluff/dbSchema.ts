import { sql } from 'drizzle-orm';
import { check, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { users } from '../../features/account/dbSchema';

/** @public 画里有话 cumulative completed games. */
export const drawbluffUserStats = sqliteTable(
  'drawbluff_user_stats',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    gamesPlayed: integer('games_played').notNull(),
    correctGuesses: integer('correct_guesses').notNull(),
    votesCast: integer('votes_cast').notNull(),
    fooledPlayers: integer('fooled_players').notNull(),
    drawingGuesses: integer('drawing_guesses').notNull(),
    flowersReceived: integer('flowers_received').notNull(),
    eggsReceived: integer('eggs_received').notNull(),
    tomatoesReceived: integer('tomatoes_received').notNull(),
  },
  (table) => [
    check(
      'drawbluff_user_stats_games_played_check',
      sql`typeof(${table.gamesPlayed}) = 'integer' AND ${table.gamesPlayed} >= 0`,
    ),
  ],
);
