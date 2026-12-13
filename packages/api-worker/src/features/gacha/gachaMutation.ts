/**
 * Gacha mutations (open a pack, exchange shards) as one conditional `user_stats` update.
 *
 * The row's `last_gacha_mutation` keeps the latest mutation's key, request and response, so a
 * resent request with that key replays the committed result. The client starts a new key only
 * after the previous operation is confirmed (`GachaOperationStore.begin`), so the latest key covers
 * every resend from one device. `version` optimistic concurrency orders gacha mutations against
 * settlement, rewards, daily rewards and account merges.
 */

import { and, eq, sql } from 'drizzle-orm';

import type { Db } from '../../db';
import { createLogger } from '../../platform/observability/logger';
import { userStats } from '../account/dbSchema';
import {
  type GachaMutationOperation,
  parseLastGachaMutation,
  serializeLastGachaMutation,
} from './lastMutation';

const log = createLogger('gacha');

/** Max optimistic-concurrency attempts for one gacha mutation. */
export const MAX_GACHA_OCC_ATTEMPTS = 3;

/** The `user_stats` columns a gacha mutation plans from. */
export interface GachaStatsRow {
  readonly normalPacks: number;
  readonly goldenPacks: number;
  readonly shards: number;
  readonly unlockedItems: string;
  readonly version: number;
  readonly lastGachaMutation: string | null;
}

export type GachaRejectionReason = 'INSUFFICIENT_PACKS' | 'INSUFFICIENT_SHARDS' | 'ALREADY_OWNED';

/** Balance changes, applied relative to the stored value (`column = column + delta`). */
export interface GachaStatsDelta {
  readonly normalPacks: number;
  readonly goldenPacks: number;
  readonly shards: number;
  /** Full replacement JSON; correct because the update is conditioned on the read `version`. */
  readonly unlockedItems: string;
}

export type GachaPlan<TResponse> =
  | { readonly kind: 'apply'; readonly delta: GachaStatsDelta; readonly response: TResponse }
  | { readonly kind: 'rejected'; readonly reason: GachaRejectionReason };

export type GachaMutationOutcome<TResponse> =
  | {
      readonly kind: 'committed';
      readonly response: TResponse;
      readonly versionBefore: number;
      readonly previousKey: string | null;
    }
  | { readonly kind: 'replay'; readonly response: TResponse }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'rejected'; readonly reason: GachaRejectionReason | 'NO_STATS' }
  | { readonly kind: 'exhausted' };

export interface GachaMutationInput<TResponse> {
  readonly userId: string;
  readonly key: string;
  readonly operation: GachaMutationOperation;
  /** Canonical JSON of the request's business fields. */
  readonly requestJson: string;
  readonly decodeResponse: (value: unknown) => TResponse;
  /** Pure business rule: what this mutation changes on `stats`, and what it answers. */
  readonly plan: (stats: GachaStatsRow) => GachaPlan<TResponse>;
}

function readGachaStats(db: Db, userId: string): Promise<GachaStatsRow | undefined> {
  return db
    .select({
      normalPacks: userStats.normalPacks,
      goldenPacks: userStats.goldenPacks,
      shards: userStats.shards,
      unlockedItems: userStats.unlockedItems,
      version: userStats.version,
      lastGachaMutation: userStats.lastGachaMutation,
    })
    .from(userStats)
    .where(eq(userStats.userId, userId))
    .get();
}

/** Replay, reject, or apply one gacha mutation as a single conditional `user_stats` update. */
export async function runGachaMutation<TResponse>(
  db: Db,
  input: GachaMutationInput<TResponse>,
): Promise<GachaMutationOutcome<TResponse>> {
  const { userId, key, operation } = input;
  let versionRead: number | null = null;
  for (let attempt = 1; attempt <= MAX_GACHA_OCC_ATTEMPTS; attempt++) {
    const stats = await readGachaStats(db, userId);
    if (stats === undefined) return { kind: 'rejected', reason: 'NO_STATS' };
    versionRead = stats.version;

    const last = parseLastGachaMutation(stats.lastGachaMutation, userId);
    if (last !== null && last.key === key) {
      if (last.operation !== operation || last.requestJson !== input.requestJson) {
        log.warn('gacha key conflict', { userId, key, operation, storedOperation: last.operation });
        return { kind: 'conflict' };
      }
      log.info('gacha replay hit', { userId, key, operation, version: stats.version });
      return { kind: 'replay', response: input.decodeResponse(last.response) };
    }

    const planned = input.plan(stats);
    if (planned.kind === 'rejected') return planned;

    const { delta } = planned;
    const updated = await db
      .update(userStats)
      .set({
        normalPacks: sql`${userStats.normalPacks} + ${delta.normalPacks}`,
        goldenPacks: sql`${userStats.goldenPacks} + ${delta.goldenPacks}`,
        shards: sql`${userStats.shards} + ${delta.shards}`,
        unlockedItems: delta.unlockedItems,
        lastGachaMutation: serializeLastGachaMutation({
          key,
          operation,
          requestJson: input.requestJson,
          response: planned.response,
        }),
        version: sql`${userStats.version} + 1`,
        updatedAt: sql`datetime('now')`,
      })
      .where(and(eq(userStats.userId, userId), eq(userStats.version, stats.version)))
      .returning({ version: userStats.version });

    if (updated.length === 1) {
      return {
        kind: 'committed',
        response: planned.response,
        versionBefore: stats.version,
        previousKey: last?.key ?? null,
      };
    }
    if (updated.length !== 0) {
      throw new Error(
        `[FAIL-FAST] Gacha ${operation} for ${userId} updated ${updated.length} user_stats rows`,
      );
    }
    // Another write (settlement, reward, daily reward, merge, or this key's concurrent twin)
    // bumped the version first: re-read and decide again.
    log.info('gacha occ retry', { userId, operation, key, attempt, versionRead: stats.version });
  }
  log.error('gacha occ exhausted', { userId, operation, key, versionRead });
  return { kind: 'exhausted' };
}
