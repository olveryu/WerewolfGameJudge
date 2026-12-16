/**
 * Auth Route Handlers — self-implemented auth API (Hono routes)
 *
 * Covers anonymous login, email signup/signin, password management, and session recovery.
 * JWT issuing/verification; passwords hashed via PBKDF2 and stored in D1.
 *
 * @throws HTTP error codes thrown/returned by each route:
 * - POST /auth/anonymous — no special errors
 * - POST /auth/signup — 409 EMAIL_ALREADY_REGISTERED | 429 TOO_MANY_ATTEMPTS | 500 ACCOUNT_MERGE_FAILED
 * - POST /auth/signin — 429 TOO_MANY_ATTEMPTS (10/15min) | 401 INVALID_CREDENTIALS
 * - PUT /auth/password — 400 NO_PASSWORD (anonymous/WeChat user) | 401 old password incorrect
 * - POST /auth/signout — no special errors
 * - POST /auth/forgot-password — 500 EMAIL_SEND_FAILED
 * - POST /auth/reset-password — 400 INVALID_OR_EXPIRED_CODE (expired/5-attempt limit/already used)
 * - POST /auth/refresh — 401 INVALID_REFRESH_TOKEN
 * - POST /auth/wechat-claim — 504 WECHAT_TIMEOUT | 401 WECHAT_AUTH_FAILED
 * - POST /auth/claim — 404 nonce not found | 410 CLAIM_EXPIRED (>2 minutes)
 * - POST /auth/claim-bind — 404 | 410 | 409 OPENID_ALREADY_BOUND
 */

import { getLevel } from '@game-judge/game-engine/product/growth';
import {
  getItemRarity,
  parseUnlockedRewardIds,
  WELCOME_PACKS,
} from '@game-judge/game-engine/product/rewards';
import { eq, sql } from 'drizzle-orm';
import { Hono } from 'hono';

import { createDb } from '../../db';
import type { AppEnv, Env } from '../../env';
import { GAME_ACCOUNT_COUNTERS } from '../../games/catalog';
import {
  buildToolboxPresetMergeStatements,
  isToolboxPresetNameConflict,
} from '../../games/toolbox/presets';
import { jsonBody } from '../../platform/http/jsonBody';
import {
  REASON_RATE_LIMITED,
  requestClientIp,
  takeRateLimitToken,
} from '../../platform/http/rateLimit';
import { readCloudflareRequestMetadata } from '../../platform/http/requestMetadata';
import { createLogger } from '../../platform/observability/logger';
import { requireDatabaseGrowthCapacity } from '../../platform/storage/capacity';
import { parseCanonicalIsoTimestampMs } from '../../platform/time/canonicalIsoTimestamp';
import { users, userStats } from '../account/dbSchema';
import { mergeGameCounters } from '../account/gameStats';
import { createEmptyUserMetadata, selectAuthUserResponse } from '../account/profile';
import { loginAttempts, passwordResetTokens, wxClaims } from './dbSchema';
import { reservePasswordAttemptBudget } from './passwordAttemptBudget';
import { hashPassword, verifyPassword } from './passwordHash';
import { sendPasswordResetEmail } from './passwordResetEmail';
import {
  changePasswordSchema,
  claimNonceSchema,
  forgotPasswordSchema,
  refreshTokenSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
  wechatClaimSchema,
} from './schemas';
import {
  authenticateAccessToken,
  bumpTokenVersion,
  extractBearerToken,
  issueTokenPair,
  requireAuth,
  revokeAllRefreshTokens,
  rotateRefreshToken,
} from './tokenAuth';
import { getWeChatAuthStub } from './wechat/weChatAuthStub';

const log = createLogger('auth');

/** Auth-related routes (signup/signin/refresh/password reset). */
export const authRoutes = new Hono<AppEnv>();

/** Map Cloudflare edge metadata to the account persistence columns. */
function requestGeo(request: Request) {
  const metadata = readCloudflareRequestMetadata(request);
  return {
    lastCountry: metadata.country ?? null,
    lastColo: metadata.colo ?? null,
  };
}

/** Bounded retries when inventories or toolbox preset names change during a merge. */
const MERGE_CONFLICT_ATTEMPTS = 3;

/**
 * Account-merge duplicates are compensated at the ticket-era rate (one ticket per duplicate)
 * converted like the pack migration: 5 tickets → 1 pack, rounded up.
 */
const DUPLICATES_PER_COMPENSATION_PACK = 5;

function latestLoginRewardTimestamp(source: string | null, target: string | null): string | null {
  if (source === null) {
    if (target !== null) {
      parseCanonicalIsoTimestampMs(target, 'target user_stats.last_login_reward_at');
    }
    return target;
  }

  const sourceTime = parseCanonicalIsoTimestampMs(source, 'source user_stats.last_login_reward_at');
  if (target === null) return source;

  const targetTime = parseCanonicalIsoTimestampMs(target, 'target user_stats.last_login_reward_at');
  return sourceTime > targetTime ? source : target;
}

/** Grant welcome packs to a newly registered user (upsert; accumulates if row exists) */
async function grantWelcomeBonus(db: ReturnType<typeof createDb>, userId: string): Promise<void> {
  await db
    .insert(userStats)
    .values({
      userId,
      normalPacks: WELCOME_PACKS.normalPacks,
      goldenPacks: WELCOME_PACKS.goldenPacks,
      updatedAt: sql`datetime('now')`,
    })
    .onConflictDoUpdate({
      target: userStats.userId,
      set: {
        normalPacks: sql`${userStats.normalPacks} + ${WELCOME_PACKS.normalPacks}`,
        goldenPacks: sql`${userStats.goldenPacks} + ${WELCOME_PACKS.goldenPacks}`,
        updatedAt: sql`datetime('now')`,
      },
    });
}

/**
 * Merge user_stats from sourceId into targetId before account deletion.
 * - xp / games_played / packs / shards: sum
 * - unlocked_items: union; duplicates compensated in packs, one pack per started five
 *   (legendary/mythic → golden, others → normal)
 * - version: max + 1
 * - last_gacha_mutation: the target keeps its own; the source's is dropped with its row
 */
async function buildAccountMergeStatements(
  database: D1Database,
  sourceId: string,
  targetId: string,
): Promise<D1PreparedStatement[]> {
  const db = createDb(database);
  const [sourceStats, targetStats] = await Promise.all([
    db.select().from(userStats).where(eq(userStats.userId, sourceId)).get(),
    db.select().from(userStats).where(eq(userStats.userId, targetId)).get(),
  ]);

  const statements = [
    database
      .prepare(
        `INSERT INTO game_account_merges
      (source_id, target_id, source_version, target_version) VALUES (?, ?, ?, ?)`,
      )
      .bind(sourceId, targetId, sourceStats?.version ?? null, targetStats?.version ?? null),
    // If both accounts played, keep the target seat. Deletion unlinks the other seat.
    database
      .prepare(
        `UPDATE game_match_players AS source SET user_id = ?2
      WHERE source.user_id = ?1 AND NOT EXISTS (
        SELECT 1 FROM game_match_players target
        WHERE target.match_id = source.match_id AND target.user_id = ?2
      )`,
      )
      .bind(sourceId, targetId),
    ...GAME_ACCOUNT_COUNTERS.map((table) => mergeGameCounters(database, table, sourceId, targetId)),
    database
      .prepare(
        `UPDATE game_settlement_results AS source SET user_id=?2
      WHERE source.user_id=?1 AND NOT EXISTS (
        SELECT 1 FROM game_settlement_results target
        WHERE target.effect_id=source.effect_id AND target.user_id=?2
      )`,
      )
      .bind(sourceId, targetId),
    database
      .prepare(
        `UPDATE product_game_reward_results AS source SET user_id=?2
      WHERE source.user_id=?1 AND NOT EXISTS (
        SELECT 1 FROM product_game_reward_results target
        WHERE target.settlement_id=source.settlement_id AND target.user_id=?2
      )`,
      )
      .bind(sourceId, targetId),
  ];
  if (!sourceStats) return statements;

  const sourceItems = parseUnlockedRewardIds(sourceStats.unlockedItems);

  if (!targetStats) {
    const insert = db
      .insert(userStats)
      .values({
        userId: targetId,
        xp: sourceStats.xp,
        level: getLevel(sourceStats.xp),
        gamesPlayed: sourceStats.gamesPlayed,
        lastRoomCode: sourceStats.lastRoomCode,
        unlockedItems: sourceStats.unlockedItems,
        normalPacks: sourceStats.normalPacks,
        goldenPacks: sourceStats.goldenPacks,
        shards: sourceStats.shards,
        version: sourceStats.version + 1,
        lastLoginRewardAt: latestLoginRewardTimestamp(sourceStats.lastLoginRewardAt, null),
        updatedAt: sql`datetime('now')`,
      })
      .toSQL();
    return [...statements, database.prepare(insert.sql).bind(...insert.params)];
  }

  // Both have stats — merge
  const targetItems = parseUnlockedRewardIds(targetStats.unlockedItems);
  const targetSet = new Set(targetItems);

  // Count duplicates per compensation pool
  let normalDuplicates = 0;
  let goldenDuplicates = 0;
  for (const id of sourceItems) {
    if (targetSet.has(id)) {
      if (getItemRarity(id) === 'legendary' || getItemRarity(id) === 'mythic') {
        goldenDuplicates++;
      } else {
        normalDuplicates++;
      }
    }
  }

  const normalCompensation = Math.ceil(normalDuplicates / DUPLICATES_PER_COMPENSATION_PACK);
  const goldenCompensation = Math.ceil(goldenDuplicates / DUPLICATES_PER_COMPENSATION_PACK);

  // Union of unlocked items
  const mergedSet = new Set([...targetItems, ...sourceItems]);
  const mergedItems = JSON.stringify([...mergedSet]);
  const mergedXp = sourceStats.xp + targetStats.xp;

  const update = db
    .update(userStats)
    .set({
      xp: mergedXp,
      level: getLevel(mergedXp),
      gamesPlayed: sourceStats.gamesPlayed + targetStats.gamesPlayed,
      normalPacks: targetStats.normalPacks + sourceStats.normalPacks + normalCompensation,
      goldenPacks: targetStats.goldenPacks + sourceStats.goldenPacks + goldenCompensation,
      shards: sourceStats.shards + targetStats.shards,
      unlockedItems: mergedItems,
      version: Math.max(sourceStats.version, targetStats.version) + 1,
      lastRoomCode:
        (sourceStats.updatedAt ?? '') > (targetStats.updatedAt ?? '')
          ? sourceStats.lastRoomCode
          : targetStats.lastRoomCode,
      lastLoginRewardAt: latestLoginRewardTimestamp(
        sourceStats.lastLoginRewardAt,
        targetStats.lastLoginRewardAt,
      ),
      updatedAt: sql`datetime('now')`,
    })
    .where(eq(userStats.userId, targetId))
    .toSQL();
  return [...statements, database.prepare(update.sql).bind(...update.params)];
}

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/anonymous — anonymous login
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.post('/anonymous', async (c) => {
  const env = c.env;
  // Free accounts multiply every per-user budget (room lookups); cap them per client IP.
  if (!(await takeRateLimitToken(env.ANONYMOUS_SIGNUP_LIMITER, requestClientIp(c.req.raw)))) {
    return c.json({ success: false, reason: REASON_RATE_LIMITED }, 429);
  }
  await requireDatabaseGrowthCapacity(env.DB);
  const db = createDb(env.DB);
  const userId = crypto.randomUUID();
  const geo = requestGeo(c.req.raw);

  const now = sql`datetime('now')`;
  await db.insert(users).values({
    id: userId,
    isAnonymous: 1,
    ...geo,
    createdAt: now,
    updatedAt: now,
  });

  const tokens = await issueTokenPair(userId, env, 0);

  return c.json(
    {
      ...tokens,
      user: {
        id: userId,
        is_anonymous: true,
        email: null,
        has_wechat: false,
        user_metadata: createEmptyUserMetadata(),
      },
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/signup — email signup (or anonymous upgrade)
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.post('/signup', jsonBody(signUpSchema), async (c) => {
  const env = c.env;
  const db = createDb(env.DB);
  const request = c.req.raw;
  const parsed = c.req.valid('json');

  const email = parsed.email.toLowerCase().trim();
  const displayName = parsed.displayName || email.split('@')[0];

  // Check if request is from an authenticated account eligible for in-place upgrade:
  // - anonymous user
  // - WeChat-only user (no email, no password in DB)
  const bearerToken = extractBearerToken(request);
  let upgradeAccount: { userId: string; tokenVersion: number } | null = null;
  if (bearerToken !== null) {
    const authentication = await authenticateAccessToken(bearerToken, env);
    if (authentication.kind === 'authenticated') {
      if (authentication.principal.isAnonymous) {
        upgradeAccount = authentication.principal;
      } else {
        // Check DB: WeChat-only user (no email, no password) also eligible
        const row = await db
          .select({ email: users.email, passwordHash: users.passwordHash })
          .from(users)
          .where(eq(users.id, authentication.principal.userId))
          .get();

        if (row === undefined) {
          throw new Error(`Authenticated user ${authentication.principal.userId} disappeared`);
        }
        if (row.email === null && row.passwordHash === null) {
          upgradeAccount = authentication.principal;
        }
      }
    }
  }

  const passwordHash = await hashPassword(parsed.password);

  if (upgradeAccount !== null) {
    const { userId: existingUserId } = upgradeAccount;
    // In-place upgrade (anonymous or WeChat-only → email): preserve UID + existing profile
    // Check email not already taken by another user
    const existing = await db
      .select({
        id: users.id,
        passwordHash: users.passwordHash,
        tokenVersion: users.tokenVersion,
      })
      .from(users)
      .where(eq(users.email, email))
      .get();

    if (existing) {
      // ── Account merge: WeChat user binding to an existing email account ──
      // Verify the caller is a WeChat-only user (has openid, no email)
      const callerRow = await db
        .select({ wechatOpenid: users.wechatOpenid })
        .from(users)
        .where(eq(users.id, existingUserId))
        .get();

      if (callerRow === undefined) {
        throw new Error(`Authenticated user ${existingUserId} disappeared`);
      }

      if (callerRow.wechatOpenid === null || existing.passwordHash === null) {
        // Anonymous user or target has no password — cannot merge, plain conflict
        return c.json({ success: false, reason: 'EMAIL_ALREADY_REGISTERED' }, 409);
      }

      const budget = await reservePasswordAttemptBudget(env.DB, email);
      if (budget.isLimited) {
        return c.json({ success: false, reason: 'TOO_MANY_ATTEMPTS' }, 429);
      }

      // Email password verification shares its failure budget with normal sign-in.
      const mergeResult = await verifyPassword(parsed.password, existing.passwordHash);
      if (!mergeResult.valid) {
        return c.json({ success: false, reason: 'INVALID_CREDENTIALS' }, 401);
      }
      await db.delete(loginAttempts).where(eq(loginAttempts.emailHash, budget.emailHash));

      // Migrate openid to the email account and delete the WeChat shell account.
      try {
        // Recompute both snapshots on conflict; deletion cascades the old growth row.
        for (let attempt = 1; ; attempt += 1) {
          const accountStatements = await buildAccountMergeStatements(
            env.DB,
            existingUserId,
            existing.id,
          );
          const presetStatements = await buildToolboxPresetMergeStatements(
            env.DB,
            existingUserId,
            existing.id,
          );
          try {
            await env.DB.batch([
              ...accountStatements,
              // Seen words of every pool move to the surviving account (union of both).
              env.DB.prepare(
                `INSERT INTO word_seen (user_id, pool, seen)
                SELECT ?, pool, seen FROM word_seen WHERE user_id = ?
                ON CONFLICT (user_id, pool) DO UPDATE SET
                  seen = word_seen.seen || substr(excluded.seen, 2)`,
              ).bind(existing.id, existingUserId),
              ...presetStatements,
              env.DB.prepare('UPDATE users SET wechat_openid = NULL WHERE id = ?').bind(
                existingUserId,
              ),
              env.DB.prepare(
                "UPDATE users SET wechat_openid = ?, updated_at = datetime('now') WHERE id = ?",
              ).bind(callerRow.wechatOpenid, existing.id),
              env.DB.prepare('DELETE FROM users WHERE id = ?').bind(existingUserId),
            ]);
            break;
          } catch (batchErr: unknown) {
            const growthChanged =
              batchErr instanceof Error &&
              batchErr.message.includes('account merge conflict: growth changed');
            if (
              attempt >= MERGE_CONFLICT_ATTEMPTS ||
              (!growthChanged && !isToolboxPresetNameConflict(batchErr))
            ) {
              throw batchErr;
            }
            log.warn('account merge conflict, retrying', {
              conflict: growthChanged ? 'growth' : 'preset',
              userId: existingUserId,
              attempt,
            });
          }
        }
      } catch (dbErr: unknown) {
        const msg = dbErr instanceof Error ? dbErr.message : String(dbErr);
        log.error('account merge DB error', { userId: existingUserId, msg });
        return c.json({ success: false, reason: 'ACCOUNT_MERGE_FAILED' }, 500);
      }

      const mergedUser = await selectAuthUserResponse(db, existing.id);

      const tokens = await issueTokenPair(existing.id, env, existing.tokenVersion);

      return c.json(
        {
          ...tokens,
          user: mergedUser,
        },
        200,
      );
    }

    // Only overwrite display_name if caller explicitly provided one
    const updateName = parsed.displayName ? displayName : null;

    const upgradeResult = await db
      .update(users)
      .set({
        email,
        passwordHash,
        displayName: sql`COALESCE(${updateName}, ${users.displayName}, ${displayName})`,
        guestUntilMs: sql`CASE WHEN ${users.isAnonymous} = 1 THEN ${Date.now()} ELSE ${users.guestUntilMs} END`,
        isAnonymous: 0,
        updatedAt: sql`datetime('now')`,
      })
      .where(eq(users.id, existingUserId));

    if (upgradeResult.meta.changes !== 1) {
      throw new Error(
        `Expected one user while upgrading account, changed ${upgradeResult.meta.changes}`,
      );
    }

    // Welcome bonus for anonymous/WeChat → email upgrade
    await grantWelcomeBonus(db, existingUserId);

    const upgradedUser = await selectAuthUserResponse(db, existingUserId);
    const tokens = await issueTokenPair(existingUserId, env, upgradeAccount.tokenVersion);

    return c.json(
      {
        ...tokens,
        user: upgradedUser,
      },
      200,
    );
  }

  // New user registration
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .get();

  if (existing) {
    return c.json({ success: false, reason: 'EMAIL_ALREADY_REGISTERED' }, 409);
  }

  const userId = crypto.randomUUID();
  const now = sql`datetime('now')`;

  await requireDatabaseGrowthCapacity(env.DB);
  await db.insert(users).values({
    id: userId,
    email,
    passwordHash,
    displayName,
    isAnonymous: 0,
    createdAt: now,
    updatedAt: now,
  });

  // Welcome bonus for new registered user
  await grantWelcomeBonus(db, userId);

  const createdUser = await selectAuthUserResponse(db, userId);
  const tokens = await issueTokenPair(userId, env, 0);

  return c.json(
    {
      ...tokens,
      user: createdUser,
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/signin — email + password login
// ─────────────────────────────────────────────────────────────────────────────

authRoutes.post('/signin', jsonBody(signInSchema), async (c) => {
  const env = c.env;
  const db = createDb(env.DB);
  const parsed = c.req.valid('json');

  const email = parsed.email.toLowerCase().trim();
  const budget = await reservePasswordAttemptBudget(env.DB, email);

  // Rate limit check BEFORE password verification to limit brute-force.
  if (budget.isLimited) {
    return c.json({ success: false, reason: 'TOO_MANY_ATTEMPTS' }, 429);
  }

  const user = await db
    .select({
      id: users.id,
      passwordHash: users.passwordHash,
      tokenVersion: users.tokenVersion,
    })
    .from(users)
    .where(eq(users.email, email))
    .get();

  if (!user || !user.passwordHash) {
    return c.json({ success: false, reason: 'INVALID_CREDENTIALS' }, 401);
  }

  const result = await verifyPassword(parsed.password, user.passwordHash);
  if (!result.valid) {
    return c.json({ success: false, reason: 'INVALID_CREDENTIALS' }, 401);
  }

  // Successful login — clear failed attempts for this email
  await db.delete(loginAttempts).where(eq(loginAttempts.emailHash, budget.emailHash));

  // Update geo + lazy migration: bcrypt → PBKDF2 rehash on first successful login
  const geo = requestGeo(c.req.raw);
  if (result.needsRehash && result.newHash) {
    await db
      .update(users)
      .set({ passwordHash: result.newHash, ...geo, updatedAt: sql`datetime('now')` })
      .where(eq(users.id, user.id));
    log.info('rehashed password (bcrypt → PBKDF2)', { userId: user.id });
  } else {
    await db
      .update(users)
      .set({ ...geo, updatedAt: sql`datetime('now')` })
      .where(eq(users.id, user.id));
  }

  const authenticatedUser = await selectAuthUserResponse(db, user.id);
  const tokens = await issueTokenPair(user.id, env, user.tokenVersion);

  return c.json(
    {
      ...tokens,
      user: authenticatedUser,
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// PUT /auth/password — change password (authenticated user)
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.put('/password', requireAuth, jsonBody(changePasswordSchema), async (c) => {
  const env = c.env;
  const db = createDb(env.DB);
  const userId = c.var.userId;
  const parsed = c.req.valid('json');

  const user = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId))
    .get();

  if (!user || !user.passwordHash) {
    return c.json({ success: false, reason: 'NO_PASSWORD' }, 400);
  }

  const result = await verifyPassword(parsed.oldPassword, user.passwordHash);
  if (!result.valid) {
    return c.json({ success: false, reason: 'INVALID_OLD_PASSWORD' }, 401);
  }

  const newHash = await hashPassword(parsed.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: sql`datetime('now')` })
    .where(eq(users.id, userId));

  // Revoke all tokens — user must re-login with new password
  await bumpTokenVersion(userId, env);
  await revokeAllRefreshTokens(userId, env);

  return c.json({ success: true }, 200);
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/signout — sign out (revoke tokens, log out all devices)
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.post('/signout', requireAuth, async (c) => {
  const userId = c.var.userId;
  const env = c.env;

  // Bump token version to invalidate all access tokens
  await bumpTokenVersion(userId, env);
  // Delete all refresh tokens
  await revokeAllRefreshTokens(userId, env);

  return c.json({ success: true }, 200);
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/forgot-password — send password reset verification code email
// ─────────────────────────────────────────────────────────────────────────────

/** Rate limit: max reset requests per email per hour */
const RESET_RATE_LIMIT = 3;
/** Reset code TTL in minutes */
const RESET_CODE_TTL_MINUTES = 15;
/** Max verification attempts per reset code before invalidation */
const RESET_VERIFY_ATTEMPT_LIMIT = 5;

async function sha256(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Fetch the stored token_hash for a given token id (used after attempt-count check). */
async function getTokenHash(tokenId: string, env: Env): Promise<string | null> {
  const db = createDb(env.DB);
  const row = await db
    .select({ tokenHash: passwordResetTokens.tokenHash })
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.id, tokenId))
    .get();
  return row?.tokenHash ?? null;
}

authRoutes.post('/forgot-password', jsonBody(forgotPasswordSchema), async (c) => {
  const env = c.env;
  const db = createDb(env.DB);
  const parsed = c.req.valid('json');

  const email = parsed.email.toLowerCase().trim();

  // Rate limit BEFORE user lookup to avoid email enumeration via 429 vs 200.
  const recentCount = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(passwordResetTokens)
    .innerJoin(users, eq(passwordResetTokens.userId, users.id))
    .where(
      sql`${users.email} = ${email} AND ${passwordResetTokens.createdAt} > datetime('now', '-1 hour')`,
    )
    .get();

  if (recentCount && recentCount.count >= RESET_RATE_LIMIT) {
    // Return 200 (not 429) so attackers cannot distinguish registered vs unregistered
    return c.json({ success: true }, 200);
  }

  // Check user exists (non-anonymous with password)
  const user = await db
    .select({ id: users.id })
    .from(users)
    .where(
      sql`${users.email} = ${email} AND ${users.isAnonymous} = 0 AND ${users.passwordHash} IS NOT NULL`,
    )
    .get();

  if (!user) {
    // Don't reveal whether email exists — return success either way
    return c.json({ success: true }, 200);
  }

  // Invalidate any previous unused tokens for this user
  await db
    .update(passwordResetTokens)
    .set({ isUsed: 1 })
    .where(sql`${passwordResetTokens.userId} = ${user.id} AND ${passwordResetTokens.isUsed} = 0`);

  // Generate 6-digit code (CSPRNG) and store hashed
  const randomBuf = new Uint32Array(1);
  crypto.getRandomValues(randomBuf);
  const code = String(100000 + (randomBuf[0] % 900000));
  const tokenHash = await sha256(code + email);
  const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MINUTES * 60 * 1000).toISOString();

  await db.insert(passwordResetTokens).values({
    id: sql`lower(hex(randomblob(16)))`,
    userId: user.id,
    tokenHash,
    expiresAt,
    createdAt: sql`datetime('now')`,
  });

  // Send email (fire-and-forget resilience: if email fails, user can retry)
  try {
    await sendPasswordResetEmail(env, email, code);
  } catch (error) {
    log.error('failed to send reset email', {
      error: error instanceof Error ? error.message : String(error),
    });
    return c.json({ success: false, reason: 'EMAIL_SEND_FAILED' }, 500);
  }

  return c.json({ success: true }, 200);
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/reset-password — reset password via verification code + auto sign-in
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.post('/reset-password', jsonBody(resetPasswordSchema), async (c) => {
  const env = c.env;
  const db = createDb(env.DB);
  const parsed = c.req.valid('json');

  const email = parsed.email.toLowerCase().trim();
  const tokenHash = await sha256(parsed.code + email);

  // Find valid token (also check verify_attempts limit)
  const token = await db
    .select({
      id: passwordResetTokens.id,
      userId: passwordResetTokens.userId,
      verifyAttempts: passwordResetTokens.verifyAttempts,
    })
    .from(passwordResetTokens)
    .innerJoin(users, eq(passwordResetTokens.userId, users.id))
    .where(
      sql`${users.email} = ${email} AND ${passwordResetTokens.isUsed} = 0 AND ${passwordResetTokens.expiresAt} > ${new Date().toISOString()}`,
    )
    .orderBy(sql`${passwordResetTokens.createdAt} DESC`)
    .limit(1)
    .get();

  if (!token || token.verifyAttempts >= RESET_VERIFY_ATTEMPT_LIMIT) {
    return c.json({ success: false, reason: 'INVALID_OR_EXPIRED_CODE' }, 400);
  }

  // Increment verify attempts before checking hash to prevent brute force
  await db
    .update(passwordResetTokens)
    .set({ verifyAttempts: sql`${passwordResetTokens.verifyAttempts} + 1` })
    .where(eq(passwordResetTokens.id, token.id));

  // Invalidate token if attempt limit now reached
  if (token.verifyAttempts + 1 >= RESET_VERIFY_ATTEMPT_LIMIT) {
    await db
      .update(passwordResetTokens)
      .set({ isUsed: 1 })
      .where(eq(passwordResetTokens.id, token.id));
  }

  // Verify hash
  if (tokenHash !== (await getTokenHash(token.id, env))) {
    return c.json({ success: false, reason: 'INVALID_OR_EXPIRED_CODE' }, 400);
  }

  // Mark token as used
  await db
    .update(passwordResetTokens)
    .set({ isUsed: 1 })
    .where(eq(passwordResetTokens.id, token.id));

  // Update password + revoke old tokens
  const newHash = await hashPassword(parsed.newPassword);
  await db
    .update(users)
    .set({ passwordHash: newHash, updatedAt: sql`datetime('now')` })
    .where(eq(users.id, token.userId));

  const newVer = await bumpTokenVersion(token.userId, env);
  await revokeAllRefreshTokens(token.userId, env);

  const authenticatedUser = await selectAuthUserResponse(db, token.userId);
  // Auto-login: issue new token pair
  const tokens = await issueTokenPair(token.userId, env, newVer);

  return c.json(
    {
      success: true,
      ...tokens,
      user: authenticatedUser,
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/refresh — refresh token rotation (exchange for new access + refresh token)
// ─────────────────────────────────────────────────────────────────────────────
authRoutes.post('/refresh', jsonBody(refreshTokenSchema), async (c) => {
  const env = c.env;
  const parsed = c.req.valid('json');

  const result = await rotateRefreshToken(parsed.refresh_token, env);
  if (result.kind === 'invalid') {
    return c.json({ success: false, reason: 'INVALID_REFRESH_TOKEN' }, 401);
  }
  if (result.kind === 'reuseDetected') {
    log.warn('refresh token family revoked after reuse', { userId: result.userId });
    return c.json({ success: false, reason: 'INVALID_REFRESH_TOKEN' }, 401);
  }
  if (result.kind === 'replayed') {
    log.info('refresh token rotation replayed', { userId: result.userId });
  }

  return c.json(
    {
      access_token: result.accessToken,
      refresh_token: result.refreshToken,
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/wechat-claim — mini-program native-side pre-login (code + nonce -> store openid for later claim)
// ─────────────────────────────────────────────────────────────────────────────

authRoutes.post('/wechat-claim', jsonBody(wechatClaimSchema), async (c) => {
  const env = c.env;
  const { code, nonce } = c.req.valid('json');

  // Exchange code for openid via WeChatAuthProxy DO
  const wxStub = getWeChatAuthStub(env);
  let wxData: { openid?: string; errcode?: number; errmsg?: string };
  try {
    wxData = await wxStub.code2Session(code, env.WECHAT_APP_ID, env.WECHAT_APP_SECRET);
  } catch (err) {
    log.warn('wechat-claim code2Session timeout', {
      error: err instanceof Error ? err.message : String(err),
    });
    return c.json({ success: false, reason: 'WECHAT_TIMEOUT' }, 504);
  }

  if (!wxData.openid) {
    return c.json({ success: false, reason: 'WECHAT_AUTH_FAILED', errcode: wxData.errcode }, 401);
  }

  const openid = wxData.openid;
  const db = createDb(env.DB);

  // Store openid by nonce (upsert: if same nonce retried, overwrite)
  await db
    .insert(wxClaims)
    .values({
      nonce,
      openid,
      createdAt: sql`datetime('now')`,
    })
    .onConflictDoUpdate({
      target: wxClaims.nonce,
      set: {
        openid,
        createdAt: sql`datetime('now')`,
      },
    });

  log.info('wechat-claim prepared', { nonce: nonce.slice(0, 8) });
  return c.json({ success: true }, 200);
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/claim — web-view redeems openid by nonce -> sign in / sign up
// ─────────────────────────────────────────────────────────────────────────────

const CLAIM_TTL_MS = 120_000; // 2 minutes

authRoutes.post('/claim', jsonBody(claimNonceSchema), async (c) => {
  const env = c.env;
  const { nonce } = c.req.valid('json');
  const db = createDb(env.DB);

  const claim = await db.select().from(wxClaims).where(eq(wxClaims.nonce, nonce)).get();

  if (!claim) {
    return c.json({ success: false, reason: 'CLAIM_NOT_FOUND' }, 404);
  }

  // Check TTL
  const createdAt = new Date(claim.createdAt + 'Z').getTime();
  if (Date.now() - createdAt > CLAIM_TTL_MS) {
    await db.delete(wxClaims).where(eq(wxClaims.nonce, nonce));
    return c.json({ success: false, reason: 'CLAIM_EXPIRED' }, 410);
  }

  // Delete claim (one-time use)
  await db.delete(wxClaims).where(eq(wxClaims.nonce, nonce));

  const { openid } = claim;
  const geo = requestGeo(c.req.raw);

  // Find or create user by openid
  let account: {
    id: string;
    email: string | null;
    isAnonymous: number;
    tokenVersion: number;
  };
  const existing = await db
    .select({
      id: users.id,
      email: users.email,
      isAnonymous: users.isAnonymous,
      tokenVersion: users.tokenVersion,
    })
    .from(users)
    .where(eq(users.wechatOpenid, openid))
    .get();

  if (existing) {
    account = existing;
    const updateResult = await db
      .update(users)
      .set({ ...geo, updatedAt: sql`datetime('now')` })
      .where(eq(users.id, account.id));
    if (updateResult.meta.changes !== 1) {
      throw new Error(`Expected one WeChat user, changed ${updateResult.meta.changes}`);
    }
  } else {
    account = {
      id: crypto.randomUUID(),
      email: null,
      isAnonymous: 0,
      tokenVersion: 0,
    };
    await requireDatabaseGrowthCapacity(env.DB);
    await db.insert(users).values({
      id: account.id,
      wechatOpenid: openid,
      isAnonymous: account.isAnonymous,
      ...geo,
      createdAt: sql`datetime('now')`,
      updatedAt: sql`datetime('now')`,
    });
    await grantWelcomeBonus(db, account.id);
  }

  const authenticatedUser = await selectAuthUserResponse(db, account.id);
  const tokens = await issueTokenPair(account.id, env, account.tokenVersion);

  log.info('claim redeemed', { userId: account.id, nonce: nonce.slice(0, 8) });
  return c.json(
    {
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      user: authenticatedUser,
    },
    200,
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// POST /auth/claim-bind — web-view uses nonce to bind openid to existing user
// ─────────────────────────────────────────────────────────────────────────────

authRoutes.post('/claim-bind', requireAuth, jsonBody(claimNonceSchema), async (c) => {
  const env = c.env;
  const { nonce } = c.req.valid('json');
  const userId = c.var.userId;
  const db = createDb(env.DB);

  const claim = await db.select().from(wxClaims).where(eq(wxClaims.nonce, nonce)).get();

  if (!claim) {
    return c.json({ success: false, reason: 'CLAIM_NOT_FOUND' }, 404);
  }

  // Check TTL
  const createdAt = new Date(claim.createdAt + 'Z').getTime();
  if (Date.now() - createdAt > CLAIM_TTL_MS) {
    await db.delete(wxClaims).where(eq(wxClaims.nonce, nonce));
    return c.json({ success: false, reason: 'CLAIM_EXPIRED' }, 410);
  }

  // Delete claim (one-time use)
  await db.delete(wxClaims).where(eq(wxClaims.nonce, nonce));

  const { openid } = claim;

  // Check if openid is already bound to another user
  const existingOwner = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.wechatOpenid, openid))
    .get();

  if (existingOwner && existingOwner.id !== userId) {
    return c.json({ success: false, reason: 'OPENID_ALREADY_BOUND' }, 409);
  }

  // Bind openid to authenticated user
  await db
    .update(users)
    .set({ wechatOpenid: openid, updatedAt: sql`datetime('now')` })
    .where(eq(users.id, userId));

  log.info('claim-bind succeeded', { userId, nonce: nonce.slice(0, 8) });
  return c.json({ success: true }, 200);
});
