/**
 * gachaApi — card-pack client API
 *
 * Queries pack balances, opens one pack per request, replays a ticket-era draw an older client
 * left pending, claims the daily login pack and exchanges shards. Wrapped uniformly via apiClient.
 */

import {
  type GachaCard,
  type GachaDailyRewardResponse,
  type GachaExchangeResponse,
  type GachaLegacyDrawResponse,
  type GachaOpenResponse,
  type GachaStatus,
  type PackType,
  parseGachaDailyRewardResponse,
  parseGachaExchangeResponse,
  parseGachaLegacyDrawResponse,
  parseGachaOpenResponse,
  parseGachaStatus,
} from '@game-judge/game-engine/product/rewards';

import { apiClient } from '@/platform/http/client';

export type { GachaCard, GachaOpenResponse, PackType };
export type DailyRewardResponse = GachaDailyRewardResponse;
export type ExchangeResponse = GachaExchangeResponse;
export type LegacyDrawResponse = GachaLegacyDrawResponse;

/** Gets the current user's pack balances, shards and collection size. */
export async function fetchGachaStatus(signal?: AbortSignal): Promise<GachaStatus> {
  return apiClient.json({
    method: 'GET',
    path: '/api/gacha/status',
    auth: 'required',
    idempotent: true,
    decode: parseGachaStatus,
    signal,
  });
}

/** Opens one pack; the server replays the cached pack for a repeated idempotencyKey. */
export async function openPack(
  packType: PackType,
  idempotencyKey: string,
): Promise<GachaOpenResponse> {
  return apiClient.json({
    method: 'POST',
    path: '/api/gacha/open',
    auth: 'required',
    idempotent: true,
    body: { packType, idempotencyKey },
    decode: parseGachaOpenResponse,
  });
}

/**
 * Replays a ticket-era draw under its original key. The server answers only for a draw it
 * committed before the pack migration; any other key is 410 GONE (nothing was spent).
 */
export async function replayLegacyDraw(
  drawType: PackType,
  count: number,
  idempotencyKey: string,
): Promise<LegacyDrawResponse> {
  return apiClient.json({
    method: 'POST',
    path: '/api/gacha/draw',
    auth: 'required',
    idempotent: true,
    body: { drawType, count, idempotencyKey },
    decode: parseGachaLegacyDrawResponse,
  });
}

/** Claims the daily login pack; the server's cooldown rejects a duplicate claim. */
export async function claimDailyReward(): Promise<DailyRewardResponse> {
  return apiClient.json({
    method: 'POST',
    path: '/api/gacha/daily-reward',
    auth: 'required',
    idempotent: true,
    body: {},
    decode: parseGachaDailyRewardResponse,
  });
}

/** Exchanges shards for an item; the server replays the cached response for a repeated idempotencyKey. */
export async function exchangeShard(
  rewardId: string,
  idempotencyKey: string,
): Promise<ExchangeResponse> {
  return apiClient.json({
    method: 'POST',
    path: '/api/gacha/exchange',
    auth: 'required',
    idempotent: true,
    body: { rewardId, idempotencyKey },
    decode: parseGachaExchangeResponse,
  });
}
