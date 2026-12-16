/** Catalog-dispatched public game statistics routes. */

import { isGameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import { Hono } from 'hono';

import type { AppEnv } from '../env';
import {
  getMatchDetail,
  listMatchHistory,
  parseHistoryCursor,
} from '../features/account/matchHistory';
import { requireAuth, requireNonAnonymous } from '../features/auth/tokenAuth';
import { WORKER_GAME_CATALOG } from './catalog';

export const publicGameStatsRoutes = new Hono<AppEnv>();

publicGameStatsRoutes.get('/games/:gameType/users/:userId/stats', requireAuth, async (c) => {
  const gameType = c.req.param('gameType');
  if (!isGameType(gameType)) {
    return c.json({ success: false, reason: 'GAME_TYPE_NOT_FOUND' }, 404);
  }

  const stats = await WORKER_GAME_CATALOG[gameType].getPublicUserStats(
    c.req.param('userId'),
    c.env,
  );
  return c.json(stats, 200);
});

const historyPath = '/games/:gameType/users/:userId/history';

publicGameStatsRoutes.get(historyPath, requireAuth, requireNonAnonymous, async (c) => {
  const { gameType, userId } = c.req.param();
  if (!isGameType(gameType)) {
    return c.json({ success: false, reason: 'GAME_TYPE_NOT_FOUND' }, 404);
  }
  const value = c.req.query('cursor');
  const cursor = value === undefined ? undefined : parseHistoryCursor(value);
  if (cursor === null) {
    return c.json({ success: false, reason: 'VALIDATION_ERROR', detail: 'Invalid cursor' }, 400);
  }
  const scope = { gameType, targetId: userId, viewerId: c.var.userId, now: Date.now() };
  return c.json(await listMatchHistory(c.env.DB, scope, cursor));
});

publicGameStatsRoutes.get(
  `${historyPath}/:matchId`,
  requireAuth,
  requireNonAnonymous,
  async (c) => {
    const { gameType, userId, matchId } = c.req.param();
    if (!isGameType(gameType)) {
      return c.json({ success: false, reason: 'GAME_TYPE_NOT_FOUND' }, 404);
    }
    if (!/^[1-9]\d*$/.test(matchId) || !Number.isSafeInteger(Number(matchId))) {
      return c.json({ success: false, reason: 'VALIDATION_ERROR', detail: 'Invalid matchId' }, 400);
    }
    const scope = { gameType, targetId: userId, viewerId: c.var.userId, now: Date.now() };
    const detail = await getMatchDetail(c.env.DB, scope, Number(matchId));
    if (!detail) return c.json({ success: false, reason: 'MATCH_NOT_FOUND' }, 404);
    return c.json(detail);
  },
);
