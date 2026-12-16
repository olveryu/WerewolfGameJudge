/** Match history is scoped to the selected profile, not to the viewer's participation. */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { createDb } from '../../db';
import { isMatchGame, matchPolicy } from './matchPolicy';

const PAGE_SIZE = 10;
const PUBLIC_LIMIT = 15;
const detailsSchema = z.record(z.string(), z.number());

interface Scope {
  gameType: GameType;
  targetId: string;
  viewerId: string;
  now: number;
}

interface Cursor {
  completedAt: number;
  matchId: number;
}

export function parseHistoryCursor(value: string): Cursor | null {
  if (value.length > 44) return null;
  try {
    const decoded = atob(value);
    if (!/^\d+:[1-9]\d*$/.test(decoded)) return null;
    const [completedAt, matchId] = decoded.split(':').map(Number);
    if (Number.isSafeInteger(completedAt) && Number.isSafeInteger(matchId)) {
      return { completedAt, matchId };
    }
  } catch {
    return null;
  }
  return null;
}

interface SeatRow {
  seat: number;
  role: string | null;
  team: string | null;
  outcome: 'win' | 'loss' | 'draw' | null;
  score: number | null;
  details: string | null;
}

function seatResult(row: SeatRow) {
  return {
    seat: row.seat,
    role: row.role,
    team: row.team,
    outcome: row.outcome,
    score: row.score,
    details: row.details === null ? null : detailsSchema.parse(JSON.parse(row.details)),
  };
}

const seatColumns = sql`p.seat, p.role_id AS role, p.team, p.outcome, p.score, p.details`;

// Materialize only for visitors: cursor and direct-link filters must never shift the public window.
// For self, let SQLite push the tuple seek or match lookup down to the indexed player rows.
function visibleMatches({ targetId, viewerId, gameType, now }: Scope, cursor?: Cursor) {
  const self = targetId === viewerId;
  const cutoff = isMatchGame(gameType) ? now - matchPolicy(gameType).visibilityDelayMs : now;
  // Supply a single index bound. A competing timestamp bound makes SQLite scan all ties.
  const bound =
    self && cursor && cursor.completedAt <= cutoff
      ? sql`(p.completed_at, p.match_id) < (${cursor.completedAt}, ${cursor.matchId})`
      : sql`p.completed_at <= ${cutoff}`;
  return sql`WITH visible AS ${self ? sql`` : sql`MATERIALIZED`} (
    SELECT p.match_id, p.completed_at, m.practice, m.room_code, m.player_count, ${seatColumns}
    FROM game_match_players p JOIN game_matches m
      ON m.id = p.match_id AND m.completed_at = p.completed_at AND m.game_type = p.game_type
    WHERE p.user_id = ${targetId} AND p.game_type = ${gameType}
      AND ${bound} AND m.visible_at <= ${now} AND m.applied = 1
      ${self ? sql`` : sql`ORDER BY p.completed_at DESC, p.match_id DESC LIMIT ${PUBLIC_LIMIT}`}
  )`;
}

interface MatchRow extends Cursor {
  practice: number;
}

export async function listMatchHistory(db: D1Database, scope: Scope, cursor?: Cursor) {
  const rows = await createDb(db).all<MatchRow & SeatRow & { playerCount: number }>(sql`
    ${visibleMatches(scope, cursor)}
    SELECT match_id AS matchId, completed_at AS completedAt, practice, player_count AS playerCount,
      seat, role, team, outcome, score, details
    FROM visible
    ${cursor && scope.viewerId !== scope.targetId ? sql`WHERE (completed_at, match_id) < (${cursor.completedAt}, ${cursor.matchId})` : sql``}
    ORDER BY completed_at DESC, match_id DESC LIMIT ${PAGE_SIZE + 1}
  `);
  const items = rows.slice(0, PAGE_SIZE).map((row) => ({
    matchId: String(row.matchId),
    completedAt: row.completedAt,
    practice: row.practice === 1,
    playerCount: row.playerCount,
    ...seatResult(row),
  }));
  const last = items[PAGE_SIZE - 1];
  return {
    items,
    nextCursor: rows.length > PAGE_SIZE ? btoa(`${last.completedAt}:${last.matchId}`) : null,
  };
}

interface PlayerRow extends MatchRow, SeatRow {
  roomCode: string;
  displayName: string | null;
  avatarUrl: string | null;
  isTarget: number;
  isSelf: number;
}

export async function getMatchDetail(db: D1Database, scope: Scope, matchId: number) {
  const rows = await createDb(db).all<PlayerRow>(sql`
    ${visibleMatches(scope)}
    SELECT v.match_id AS matchId, v.completed_at AS completedAt, v.practice, v.room_code AS roomCode,
      ${seatColumns}, u.display_name AS displayName, u.avatar_url AS avatarUrl,
      p.seat = v.seat AS isTarget, p.user_id IS ${scope.viewerId} AS isSelf
    FROM visible v JOIN game_match_players p ON p.match_id = v.match_id
    LEFT JOIN users u ON u.id = p.user_id
    WHERE v.match_id = ${matchId} ORDER BY p.seat
  `);
  const match = rows[0];
  if (!match) return null;
  return {
    matchId: String(match.matchId),
    roomCode: match.roomCode,
    completedAt: match.completedAt,
    practice: match.practice === 1,
    players: rows.map((row) => ({
      ...seatResult(row),
      displayName: row.displayName,
      avatarUrl: row.avatarUrl,
      isTarget: row.isTarget === 1,
      isSelf: row.isSelf === 1,
    })),
  };
}
