/**
 * Auth Handler — integration tests
 *
 * Tests all /auth/* endpoints against the real Hono app running in
 * the @cloudflare/vitest-plugin runtime with D1.
 */

import { env, SELF } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import { ANONYMOUS_SIGNUP_LIMIT, attemptsThatExhaust } from '../../../../test/rateLimitBudget';
import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { listMatchHistory } from '../../account/matchHistory';
import { settleMatch } from '../../account/matchSettlement';
import { reservePasswordAttemptBudget } from '../passwordAttemptBudget';

// ── Response type contracts ─────────────────────────────────────────────────

interface AuthSuccessResponse {
  access_token: string;
  refresh_token: string;
  user: {
    id: string;
    email: string | null;
    is_anonymous: boolean;
    has_wechat: boolean;
    user_metadata: { display_name?: string };
  };
}

interface AuthErrorResponse {
  success: false;
  reason: string;
}

interface ResetPasswordSuccessResponse {
  success: boolean;
  access_token: string;
  user: { email: string };
}

interface TokenPairResponse {
  access_token: string;
  refresh_token: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────

/** Distinct client addresses so anonymous sign-up budgets never collide across tests. */
let clientIpCounter = 0;
function nextClientIp(): string {
  clientIpCounter += 1;
  return `203.0.113.${clientIpCounter % 200}`;
}

async function postJson(path: string, body: unknown, token?: string): Promise<Response> {
  // SELF.fetch bypasses the edge; the Worker requires the header Cloudflare always sets.
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'CF-Connecting-IP': nextClientIp(),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return SELF.fetch(`https://test.local${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

async function putJson(path: string, body: unknown, token: string): Promise<Response> {
  return SELF.fetch(`https://test.local${path}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

async function createMergeAccounts() {
  const email = 'merge@test.local';
  const password = 'pass123';
  const targetResponse = await postJson('/auth/signup', { email, password });
  expect(targetResponse.status).toBe(200);
  const target = await targetResponse.json<AuthSuccessResponse>();
  const sourceResponse = await postJson('/auth/anonymous', {});
  expect(sourceResponse.status).toBe(200);
  const source = await sourceResponse.json<AuthSuccessResponse>();
  await env.DB.prepare(
    "UPDATE users SET wechat_openid = 'merge-openid', is_anonymous = 0 WHERE id = ?",
  )
    .bind(source.user.id)
    .run();
  return { email, password, target, source };
}

/** Clean all test data between tests */
beforeEach(async () => {
  await env.DB.prepare(
    "UPDATE database_capacity SET state = 'normal', measured_at = ? WHERE id = 1",
  )
    .bind(new Date().toISOString())
    .run();
  await env.DB.exec(`DELETE FROM refresh_tokens;`);
  await env.DB.exec(`DELETE FROM password_reset_tokens;`);
  await env.DB.exec(`DELETE FROM login_attempts;`);
  await env.DB.exec(`DELETE FROM user_stats;`);
  await env.DB.exec(`DELETE FROM users;`);
});

// ── POST /auth/anonymous ────────────────────────────────────────────────────

describe('POST /auth/anonymous', () => {
  it('throttles anonymous sign-ups per client IP', async () => {
    const sameIp = (): Promise<Response> =>
      SELF.fetch('https://test.local/auth/anonymous', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '198.51.100.7' },
        body: '{}',
      });
    let throttled: Response | null = null;
    const attempts = attemptsThatExhaust(ANONYMOUS_SIGNUP_LIMIT);
    for (let attempt = 0; attempt < attempts && throttled === null; attempt += 1) {
      const response = await sameIp();
      if (response.status === 429) throttled = response;
      else expect(response.status).toBe(200);
    }
    if (throttled === null) throw new Error('Expected the sign-up budget to run out');
    expect(await throttled.json()).toEqual({ success: false, reason: 'RATE_LIMITED' });
    // A different address is unaffected.
    expect((await postJson('/auth/anonymous', {})).status).toBe(200);
  });

  it('rejects new accounts at the storage protection watermark', async () => {
    await env.DB.prepare("UPDATE database_capacity SET state = 'protected' WHERE id = 1").run();
    const response = await postJson('/auth/anonymous', {});
    expect(response.status).toBe(503);
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first()).toEqual({
      count: 0,
    });
  });
  it('creates anonymous user and returns JWT', async () => {
    const res = await postJson('/auth/anonymous', {});
    expect(res.status).toBe(200);

    const body = await res.json<AuthSuccessResponse>();
    expect(body.access_token).toBeTruthy();
    expect(body.user.id).toBeTruthy();
    expect(body.user.is_anonymous).toBe(true);
    expect(body.user.has_wechat).toBe(false);
    expect(body.user.email).toBeNull();
  });

  it('creates distinct users on consecutive calls', async () => {
    const res1 = await postJson('/auth/anonymous', {});
    const res2 = await postJson('/auth/anonymous', {});
    const body1 = await res1.json<AuthSuccessResponse>();
    const body2 = await res2.json<AuthSuccessResponse>();
    expect(body1.user.id).not.toBe(body2.user.id);
  });
});

// ── POST /auth/signup ───────────────────────────────────────────────────────

describe('POST /auth/signup', () => {
  it('moves history on merge and resolves delayed seats without doubling a shared match', async () => {
    const { email, password, target, source } = await createMergeAccounts();
    const sourceId = source.user.id;
    const targetId = target.user.id;
    const finish = (settlementId: string, participantUserIds: string[]) =>
      settleMatch(env.DB, {
        gameType: 'werewolf',
        roomCode: '1234',
        completedAt: 1,
        settlementId,
        participantUserIds,
        history: {
          practice: true,
          players: participantUserIds.map((userId, seat) => ({
            userId,
            seat,
            role: 'wolf',
            team: 'wolf',
            score: null,
            outcome: null,
            details: null,
          })),
        },
      });
    await finish('before', [sourceId]);
    await finish('shared', [sourceId, targetId]);
    await env.DB.prepare(
      `INSERT INTO avalon_user_stats (user_id,role,games_played,wins)
      VALUES (?1,'merlin',2,1),(?2,'merlin',1,1),(?1,'assassin',1,0)`,
    )
      .bind(sourceId, targetId)
      .run();
    const response = await postJson('/auth/signup', { email, password }, source.access_token);
    expect(response.status).toBe(200);
    await finish('late', [sourceId]);
    await finish('late-shared', [sourceId, targetId]);
    const history = await listMatchHistory(env.DB, {
      gameType: 'werewolf',
      viewerId: targetId,
      targetId,
      now: Date.now(),
    });
    expect(history.items.map((item) => item.seat)).toEqual([1, 0, 1, 0]);
    expect(
      (
        await env.DB.prepare(
          'SELECT role,games_played,wins FROM avalon_user_stats WHERE user_id=? ORDER BY role',
        )
          .bind(targetId)
          .all()
      ).results,
    ).toEqual([
      { role: 'assassin', games_played: 1, wins: 0 },
      { role: 'merlin', games_played: 3, wins: 2 },
    ]);
    expect(
      await env.DB.prepare(
        'SELECT COUNT(*) AS n FROM game_match_players WHERE user_id IS NULL',
      ).first('n'),
    ).toBe(2);
  });

  it('rolls back growth, identity and redirects when the final merge step fails', async () => {
    const { email, password, target, source } = await createMergeAccounts();
    await env.DB.prepare('INSERT INTO user_stats (user_id, shards) VALUES (?, 200)')
      .bind(source.user.id)
      .run();
    await env.DB.prepare(
      `CREATE TRIGGER reject_merge_delete BEFORE DELETE ON users
      BEGIN SELECT RAISE(ABORT, 'test merge interruption'); END`,
    ).run();
    try {
      const response = await postJson('/auth/signup', { email, password }, source.access_token);
      expect(response.status).toBe(500);
      expect(
        await env.DB.prepare('SELECT shards FROM user_stats WHERE user_id=?')
          .bind(source.user.id)
          .first('shards'),
      ).toBe(200);
      expect(
        await env.DB.prepare('SELECT shards FROM user_stats WHERE user_id=?')
          .bind(target.user.id)
          .first('shards'),
      ).toBe(0);
      expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM game_account_merges').first('n')).toBe(
        0,
      );
    } finally {
      await env.DB.prepare('DROP TRIGGER reject_merge_delete').run();
    }
  });

  it.each([true, false])(
    'preserves shards when merging accounts with target stats present=%s',
    async (hasTargetStats) => {
      const { email, password, target, source } = await createMergeAccounts();
      if (hasTargetStats) {
        await env.DB.prepare('UPDATE user_stats SET shards = 10 WHERE user_id = ?')
          .bind(target.user.id)
          .run();
      } else {
        await env.DB.prepare('DELETE FROM user_stats WHERE user_id = ?').bind(target.user.id).run();
      }
      await env.DB.prepare('INSERT INTO user_stats (user_id, shards) VALUES (?, 200)')
        .bind(source.user.id)
        .run();

      const response = await postJson('/auth/signup', { email, password }, source.access_token);

      expect(response.status).toBe(200);
      expect((await response.json<AuthSuccessResponse>()).user.id).toBe(target.user.id);
      expect(
        await env.DB.prepare('SELECT shards FROM user_stats WHERE user_id = ?')
          .bind(target.user.id)
          .first(),
      ).toEqual({ shards: hasTargetStats ? 210 : 200 });
      expect(
        await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(source.user.id).first(),
      ).toBeNull();
      expect(
        await env.DB.prepare('SELECT user_id FROM user_stats WHERE user_id = ?')
          .bind(source.user.id)
          .first(),
      ).toBeNull();
    },
  );

  it.each([2, 8])(
    'merges seen words of every pool when the source has seen %i Fib questions',
    async (sourceProgress) => {
      const targetResponse = await postJson('/auth/signup', {
        email: 'merge@test.local',
        password: 'pass123',
      });
      const target = await targetResponse.json<AuthSuccessResponse>();
      const sourceResponse = await postJson('/auth/anonymous', {});
      const source = await sourceResponse.json<AuthSuccessResponse>();
      await env.DB.prepare(
        "UPDATE users SET wechat_openid = 'merge-openid', is_anonymous = 0 WHERE id = ?",
      )
        .bind(source.user.id)
        .run();
      await env.DB.prepare(
        `INSERT INTO word_seen (user_id, pool, seen) VALUES
          (?, 'fibking', ?), (?, 'fibking', ',1-5,'), (?, 'drawguess', ',7,')`,
      )
        .bind(source.user.id, `,1-${sourceProgress},`, target.user.id, source.user.id)
        .run();
      const merged = await postJson(
        '/auth/signup',
        { email: 'merge@test.local', password: 'pass123' },
        source.access_token,
      );
      expect(merged.status).toBe(200);
      // The surviving account holds the union of both seen records, per pool.
      expect(
        (await env.DB.prepare('SELECT user_id, pool, seen FROM word_seen ORDER BY pool').all())
          .results,
      ).toEqual([
        { user_id: target.user.id, pool: 'drawguess', seen: ',7,' },
        { user_id: target.user.id, pool: 'fibking', seen: `,1-5,1-${sourceProgress},` },
      ]);
    },
  );

  it("keeps the target's remembered gacha mutation when merging stats", async () => {
    const { email, password, target, source } = await createMergeAccounts();
    const remembered = (key: string) =>
      JSON.stringify({
        key,
        operation: 'open',
        requestJson: '{"packType":"normal"}',
        response: {},
      });
    const targetMutation = remembered('00000000-0000-4000-8000-0000000000a1');
    await env.DB.prepare(
      `INSERT OR IGNORE INTO user_stats (user_id, updated_at) VALUES (?, datetime('now')), (?, datetime('now'))`,
    )
      .bind(target.user.id, source.user.id)
      .run();
    await env.DB.batch([
      env.DB.prepare('UPDATE user_stats SET last_gacha_mutation = ? WHERE user_id = ?').bind(
        targetMutation,
        target.user.id,
      ),
      env.DB.prepare('UPDATE user_stats SET last_gacha_mutation = ? WHERE user_id = ?').bind(
        remembered('00000000-0000-4000-8000-0000000000b2'),
        source.user.id,
      ),
    ]);

    const merged = await postJson('/auth/signup', { email, password }, source.access_token);
    expect(merged.status).toBe(200);
    expect(
      (await env.DB.prepare('SELECT user_id, last_gacha_mutation FROM user_stats').all()).results,
    ).toEqual([{ user_id: target.user.id, last_gacha_mutation: targetMutation }]);
  });

  it('moves toolbox presets to the target, renaming same-name ones with the WeChat suffix', async () => {
    const { email, password, target, source } = await createMergeAccounts();
    const config = JSON.stringify({
      identities: [{ name: '平民', description: '', count: 1 }],
      cardsPerPlayer: 1,
    });
    const long = '长'.repeat(20);
    const rows = [
      ['t1', target.user.id, '标准局'],
      ['t2', target.user.id, '标准局（微信）'],
      ['t3', target.user.id, long],
      ['s1', source.user.id, '标准局'],
      ['s2', source.user.id, long],
      ['s3', source.user.id, '独有'],
    ];
    await env.DB.batch(
      rows.map(([id, owner, name]) =>
        env.DB.prepare(
          `INSERT INTO toolbox_identity_presets
            (id, owner_user_id, name, normalized_name, config_json, version, created_at, updated_at)
          VALUES (?1, ?2, ?3, ?3, ?4, 3, '2026-01-01', '2026-01-02')`,
        ).bind(id, owner, name, config),
      ),
    );

    const response = await postJson('/auth/signup', { email, password }, source.access_token);

    expect(response.status).toBe(200);
    expect(
      (
        await env.DB.prepare(
          `SELECT id, owner_user_id, name, normalized_name, version, updated_at
          FROM toolbox_identity_presets ORDER BY id`,
        ).all()
      ).results,
    ).toEqual(
      [
        ['s1', '标准局（微信）2'],
        ['s2', `${'长'.repeat(16)}（微信）`],
        ['s3', '独有'],
        ['t1', '标准局'],
        ['t2', '标准局（微信）'],
        ['t3', long],
      ].map(([id, name]) => ({
        id,
        owner_user_id: target.user.id,
        name,
        normalized_name: name,
        version: 3,
        updated_at: '2026-01-02',
      })),
    );
  });
  it('registers new user with email and password', async () => {
    const res = await postJson('/auth/signup', {
      email: 'new@test.local',
      password: 'pass123',
    });
    expect(res.status).toBe(200);

    const body = await res.json<AuthSuccessResponse>();
    expect(body.access_token).toBeTruthy();
    expect(body.user.email).toBe('new@test.local');
    expect(body.user.is_anonymous).toBe(false);
    expect(body.user.has_wechat).toBe(false);
  });

  it('grants welcome bonus on signup', async () => {
    const res = await postJson('/auth/signup', {
      email: 'bonus@test.local',
      password: 'pass123',
    });
    const body = await res.json<AuthSuccessResponse>();

    // Check user_stats for the welcome packs (1 normal + 1 golden)
    const stats = await env.DB.prepare(
      `SELECT normal_packs, golden_packs FROM user_stats WHERE user_id = ?`,
    )
      .bind(body.user.id)
      .first<{ normal_packs: number; golden_packs: number }>();

    expect(stats!.normal_packs).toBe(1);
    expect(stats!.golden_packs).toBe(1);
  });

  it('rejects duplicate email', async () => {
    await postJson('/auth/signup', { email: 'dup@test.local', password: 'pass123' });
    const res = await postJson('/auth/signup', { email: 'dup@test.local', password: 'pass456' });
    expect(res.status).toBe(409);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('uses custom displayName when provided', async () => {
    const res = await postJson('/auth/signup', {
      email: 'named@test.local',
      password: 'pass123',
      displayName: 'MyName',
    });
    const body = await res.json<AuthSuccessResponse>();
    expect(body.user.user_metadata.display_name).toBe('MyName');
  });

  it('normalizes email to lowercase', async () => {
    const res = await postJson('/auth/signup', {
      email: 'UPPER@Test.LOCAL',
      password: 'pass123',
    });
    const body = await res.json<AuthSuccessResponse>();
    expect(body.user.email).toBe('upper@test.local');
  });

  it('upgrades anonymous user in-place', async () => {
    const before = Date.now();
    // Create anonymous user
    const anonRes = await postJson('/auth/anonymous', {});
    const anonBody = await anonRes.json<AuthSuccessResponse>();

    // Signup with same token → upgrade
    const res = await postJson(
      '/auth/signup',
      { email: 'upgraded@test.local', password: 'pass123' },
      anonBody.access_token,
    );
    expect(res.status).toBe(200);

    const body = await res.json<AuthSuccessResponse>();
    // UID should be preserved
    expect(body.user.id).toBe(anonBody.user.id);
    expect(body.user.email).toBe('upgraded@test.local');
    expect(
      await env.DB.prepare('SELECT guest_until_ms FROM users WHERE id=?')
        .bind(body.user.id)
        .first('guest_until_ms'),
    ).toBeGreaterThanOrEqual(before);
    expect(body.user.is_anonymous).toBe(false);
    expect(body.user.has_wechat).toBe(false);
  });

  it('does not upgrade an anonymous account through a revoked token', async () => {
    const anonRes = await postJson('/auth/anonymous', {});
    const anonBody = await anonRes.json<AuthSuccessResponse>();
    const signout = await postJson('/auth/signout', {}, anonBody.access_token);
    expect(signout.status).toBe(200);

    const res = await postJson(
      '/auth/signup',
      { email: 'after-signout@test.local', password: 'pass123' },
      anonBody.access_token,
    );
    expect(res.status).toBe(200);

    const body = await res.json<AuthSuccessResponse>();
    expect(body.user.id).not.toBe(anonBody.user.id);
  });

  it('rejects validation error for missing password', async () => {
    const res = await postJson('/auth/signup', { email: 'bad@test.local' });
    expect(res.status).toBe(400);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('VALIDATION_ERROR');
  });

  it('rejects unknown request fields instead of stripping them', async () => {
    const res = await postJson('/auth/signup', {
      email: 'strict@test.local',
      password: 'pass123',
      unexpected: true,
    });

    expect(res.status).toBe(400);
  });
});

// ── POST /auth/signin ───────────────────────────────────────────────────────

describe('POST /auth/signin', () => {
  beforeEach(async () => {
    // Create a registered user for signin tests
    await postJson('/auth/signup', { email: 'login@test.local', password: 'correct' });
  });

  it('authenticates with valid credentials', async () => {
    const res = await postJson('/auth/signin', {
      email: 'login@test.local',
      password: 'correct',
    });
    expect(res.status).toBe(200);

    const body = await res.json<AuthSuccessResponse>();
    expect(body.access_token).toBeTruthy();
    expect(body.user.email).toBe('login@test.local');
    expect(body.user.is_anonymous).toBe(false);
    expect(body.user.has_wechat).toBe(false);
  });

  it('rejects wrong password', async () => {
    const res = await postJson('/auth/signin', {
      email: 'login@test.local',
      password: 'wrong',
    });
    expect(res.status).toBe(401);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('INVALID_CREDENTIALS');
  });

  it('rejects non-existent email', async () => {
    const res = await postJson('/auth/signin', {
      email: 'nobody@test.local',
      password: 'whatever',
    });
    expect(res.status).toBe(401);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('INVALID_CREDENTIALS');
  });

  it('rate limits after 10 failed attempts', async () => {
    // Burn through 10 failed attempts
    for (let i = 0; i < 10; i++) {
      await postJson('/auth/signin', { email: 'login@test.local', password: 'wrong' });
    }

    // 11th attempt should be rate limited
    const res = await postJson('/auth/signin', {
      email: 'login@test.local',
      password: 'correct', // even correct password should be blocked
    });
    expect(res.status).toBe(429);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('TOO_MANY_ATTEMPTS');
  });
});

describe('shared email password attempt budget', () => {
  it.each([
    ['/auth/signin', '/auth/signup'],
    ['/auth/signup', '/auth/signin'],
    ['/auth/signup', '/auth/signup'],
  ])('shares failed attempts from %s with %s', async (attemptPath, blockedPath) => {
    const { email, password, source } = await createMergeAccounts();
    for (let attempt = 0; attempt < 10; attempt++) {
      const response = await postJson(
        attemptPath,
        { email: 'MERGE@Test.LOCAL', password: 'wrong' },
        source.access_token,
      );
      expect(response.status).toBe(401);
    }

    const response = await postJson(blockedPath, { email, password }, source.access_token);

    expect(response.status).toBe(429);
    expect(await response.json<AuthErrorResponse>()).toEqual({
      success: false,
      reason: 'TOO_MANY_ATTEMPTS',
    });
    expect(
      await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(source.user.id).first(),
    ).not.toBeNull();
  });

  it('caps concurrent merge password checks at the shared attempt limit', async () => {
    const { source } = await createMergeAccounts();

    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        postJson(
          '/auth/signup',
          { email: 'MERGE@Test.LOCAL', password: 'wrong' },
          source.access_token,
        ),
      ),
    );

    expect(responses.filter((response) => response.status === 401)).toHaveLength(10);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(10);
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM login_attempts').first()).toEqual({
      count: 10,
    });
  });

  it.each(['/auth/signin', '/auth/signup'])(
    'clears the shared failures after successful authentication through %s',
    async (successPath) => {
      const { email, password, source } = await createMergeAccounts();
      for (let attempt = 0; attempt < 9; attempt++) {
        expect(
          (await postJson('/auth/signup', { email, password: 'wrong' }, source.access_token))
            .status,
        ).toBe(401);
      }
      expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM login_attempts').first()).toEqual({
        count: 9,
      });

      const response = await postJson(successPath, { email, password }, source.access_token);

      expect(response.status).toBe(200);
      expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM login_attempts').first()).toEqual({
        count: 0,
      });
    },
  );

  it('ignores attempts outside the 15-minute window when merging', async () => {
    const { email, password, source } = await createMergeAccounts();
    for (let attempt = 0; attempt < 10; attempt++) {
      await postJson('/auth/signin', { email, password: 'wrong' });
    }
    await env.DB.prepare(
      "UPDATE login_attempts SET attempted_at = datetime('now', '-16 minutes')",
    ).run();

    expect((await postJson('/auth/signup', { email, password }, source.access_token)).status).toBe(
      200,
    );
  });

  it('bounds budget-query reads as unrelated login attempts grow tenfold', async () => {
    const { email } = await createMergeAccounts();
    for (let attempt = 0; attempt < 10; attempt++) {
      await postJson('/auth/signin', { email, password: 'wrong' });
    }
    const measured = createRowCountingDb(env.DB);
    let smallReads = 0;
    for (const size of [500, 5000]) {
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT ? UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO login_attempts (email_hash, attempted_at)
         SELECT 'unrelated-' || i, datetime('now') FROM n`,
      )
        .bind(size === 500 ? 1 : 501, size)
        .run();
      measured.reset();
      const budget = await reservePasswordAttemptBudget(measured.db, email);

      expect(budget.isLimited).toBe(true);
      // At most ten matching table/index rows each; unrelated hashes use the email index.
      expect(measured.counts.rowsRead).toBeGreaterThan(0);
      expect(measured.counts.rowsRead).toBeLessThanOrEqual(20);
      expect(measured.counts.rowsWritten).toBe(0);
      if (size === 500) smallReads = measured.counts.rowsRead;
      else expect(measured.counts.rowsRead).toBe(smallReads);
    }
  });
});

// ── PUT /auth/password ──────────────────────────────────────────────────────

describe('PUT /auth/password', () => {
  let token: string;

  beforeEach(async () => {
    const res = await postJson('/auth/signup', {
      email: 'pw@test.local',
      password: 'oldpass',
    });
    token = (await res.json<AuthSuccessResponse>()).access_token;
  });

  it('changes password with correct old password', async () => {
    const res = await putJson(
      '/auth/password',
      { oldPassword: 'oldpass', newPassword: 'newpass' },
      token,
    );
    expect(res.status).toBe(200);

    // Verify new password works
    const signinRes = await postJson('/auth/signin', {
      email: 'pw@test.local',
      password: 'newpass',
    });
    expect(signinRes.status).toBe(200);
  });

  it('rejects wrong old password', async () => {
    const res = await putJson(
      '/auth/password',
      { oldPassword: 'wrong', newPassword: 'newpass' },
      token,
    );
    expect(res.status).toBe(401);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('INVALID_OLD_PASSWORD');
  });

  it('rejects anonymous user password change', async () => {
    const anonRes = await postJson('/auth/anonymous', {});
    const anonBody = await anonRes.json<AuthSuccessResponse>();

    const res = await putJson(
      '/auth/password',
      { oldPassword: 'x', newPassword: 'newpass' },
      anonBody.access_token,
    );
    expect(res.status).toBe(400);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('NO_PASSWORD');
  });
});

// ── POST /auth/signout ──────────────────────────────────────────────────────

describe('POST /auth/signout', () => {
  it('returns success with valid token', async () => {
    const signupRes = await postJson('/auth/signup', {
      email: 'out@test.local',
      password: 'pass123',
    });
    const { access_token } = await signupRes.json<AuthSuccessResponse>();

    const res = await postJson('/auth/signout', {}, access_token);
    expect(res.status).toBe(200);

    const body = await res.json<{ success: boolean }>();
    expect(body.success).toBe(true);
  });

  it('returns 401 without token', async () => {
    const res = await postJson('/auth/signout', {});
    expect(res.status).toBe(401);
  });
});

// ── POST /auth/refresh ──────────────────────────────────────────────────────

describe('POST /auth/refresh', () => {
  it('replays the same successor when the first rotation response is lost', async () => {
    const anonymousResponse = await postJson('/auth/anonymous', {});
    const initialTokens = await anonymousResponse.json<AuthSuccessResponse>();

    const firstRotationResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    expect(firstRotationResponse.status).toBe(200);
    const firstRotation = await firstRotationResponse.json<TokenPairResponse>();

    const replayResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    expect(replayResponse.status).toBe(200);
    const replay = await replayResponse.json<TokenPairResponse>();

    expect(replay.refresh_token).toBe(firstRotation.refresh_token);
    expect(replay.access_token).toBeTruthy();
  });

  it('returns one successor to concurrent rotation requests', async () => {
    const anonymousResponse = await postJson('/auth/anonymous', {});
    const initialTokens = await anonymousResponse.json<AuthSuccessResponse>();

    const [firstResponse, secondResponse] = await Promise.all([
      postJson('/auth/refresh', { refresh_token: initialTokens.refresh_token }),
      postJson('/auth/refresh', { refresh_token: initialTokens.refresh_token }),
    ]);
    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);

    const [firstRotation, secondRotation] = await Promise.all([
      firstResponse.json<TokenPairResponse>(),
      secondResponse.json<TokenPairResponse>(),
    ]);
    expect(secondRotation.refresh_token).toBe(firstRotation.refresh_token);
  });

  it('revokes only the reused family when an older ancestor is submitted', async () => {
    const signupResponse = await postJson('/auth/signup', {
      email: 'family-isolation@test.local',
      password: 'pass123',
    });
    const initialTokens = await signupResponse.json<AuthSuccessResponse>();
    const secondFamilyResponse = await postJson('/auth/signin', {
      email: 'family-isolation@test.local',
      password: 'pass123',
    });
    const secondFamily = await secondFamilyResponse.json<AuthSuccessResponse>();
    const firstRotationResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    const firstRotation = await firstRotationResponse.json<TokenPairResponse>();
    const secondRotationResponse = await postJson('/auth/refresh', {
      refresh_token: firstRotation.refresh_token,
    });
    const secondRotation = await secondRotationResponse.json<TokenPairResponse>();

    const ancestorReuseResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    expect(ancestorReuseResponse.status).toBe(401);

    const currentTokenResponse = await postJson('/auth/refresh', {
      refresh_token: secondRotation.refresh_token,
    });
    expect(currentTokenResponse.status).toBe(401);

    const independentFamilyResponse = await postJson('/auth/refresh', {
      refresh_token: secondFamily.refresh_token,
    });
    expect(independentFamilyResponse.status).toBe(200);
  });

  it('revokes the family when its direct predecessor is reused after the overlap window', async () => {
    const anonymousResponse = await postJson('/auth/anonymous', {});
    const initialTokens = await anonymousResponse.json<AuthSuccessResponse>();
    const rotationResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    const rotation = await rotationResponse.json<TokenPairResponse>();
    const expiredReplayTimestamp = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const historyUpdate = await env.DB.prepare(`UPDATE refresh_token_rotations SET rotated_at = ?`)
      .bind(expiredReplayTimestamp)
      .run();
    expect(historyUpdate.meta.changes).toBe(1);

    const lateReplayResponse = await postJson('/auth/refresh', {
      refresh_token: initialTokens.refresh_token,
    });
    expect(lateReplayResponse.status).toBe(401);

    const currentTokenResponse = await postJson('/auth/refresh', {
      refresh_token: rotation.refresh_token,
    });
    expect(currentTokenResponse.status).toBe(401);
  });
});

// ── POST /auth/forgot-password + POST /auth/reset-password ──────────────────

describe('password reset flow', () => {
  it.each(['earlier today', 'just expired'])(
    'rejects a reset token expired %s without changing the password',
    async (expiryCase) => {
      const email = 'expired-reset@test.local';
      const signup = await postJson('/auth/signup', { email, password: 'oldpass' });
      const user = await signup.json<AuthSuccessResponse>();
      const code = '123456';
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code + email));
      const tokenHash = Array.from(new Uint8Array(hash), (byte) =>
        byte.toString(16).padStart(2, '0'),
      ).join('');
      const expiresAt = new Date();
      if (expiryCase === 'earlier today') expiresAt.setUTCHours(0, 0, 0, 0);
      else expiresAt.setTime(Date.now() - 1);
      await env.DB.prepare(
        'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)',
      )
        .bind('expired-reset', user.user.id, tokenHash, expiresAt.toISOString())
        .run();

      const response = await postJson('/auth/reset-password', {
        email,
        code,
        newPassword: 'newpass',
      });

      expect(response.status).toBe(400);
      expect(await response.json<AuthErrorResponse>()).toEqual({
        success: false,
        reason: 'INVALID_OR_EXPIRED_CODE',
      });
      expect((await postJson('/auth/signin', { email, password: 'oldpass' })).status).toBe(200);
      expect((await postJson('/auth/signin', { email, password: 'newpass' })).status).toBe(401);
    },
  );

  it('forgot-password returns success for non-existent email (no enumeration)', async () => {
    const res = await postJson('/auth/forgot-password', {
      email: 'ghost@test.local',
    });
    expect(res.status).toBe(200);

    const body = await res.json<{ success: boolean }>();
    expect(body.success).toBe(true);
  });

  it('reset-password rejects invalid code', async () => {
    // Signup first so email exists
    await postJson('/auth/signup', {
      email: 'reset@test.local',
      password: 'pass123',
    });

    const res = await postJson('/auth/reset-password', {
      email: 'reset@test.local',
      code: '000000',
      newPassword: 'newpass123',
    });
    expect(res.status).toBe(400);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('INVALID_OR_EXPIRED_CODE');
  });

  it('reset-password with valid token changes password and returns JWT', async () => {
    // Signup
    await postJson('/auth/signup', {
      email: 'resetok@test.local',
      password: 'oldpass',
    });

    // Look up the user to get userId
    const userRow = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('resetok@test.local')
      .first<{ id: string }>();

    // Manually insert a valid reset token (bypassing email send)
    const code = '123456';
    const email = 'resetok@test.local';
    // Compute SHA-256(code + email) to match what the handler verifies
    const data = new TextEncoder().encode(code + email);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const tokenHash = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, is_used, verify_attempts, created_at)
       VALUES ('tok-1', ?, ?, ?, 0, 0, datetime('now'))`,
    )
      .bind(userRow!.id, tokenHash, expiresAt)
      .run();

    // Submit reset
    const res = await postJson('/auth/reset-password', {
      email: 'resetok@test.local',
      code: '123456',
      newPassword: 'brandnew',
    });
    expect(res.status).toBe(200);

    const body = await res.json<ResetPasswordSuccessResponse>();
    expect(body.success).toBe(true);
    expect(body.access_token).toBeTruthy();
    expect(body.user.email).toBe('resetok@test.local');

    // Verify new password works
    const signinRes = await postJson('/auth/signin', {
      email: 'resetok@test.local',
      password: 'brandnew',
    });
    expect(signinRes.status).toBe(200);
  });

  it('reset-password invalidates token after 5 failed attempts', async () => {
    await postJson('/auth/signup', {
      email: 'brute@test.local',
      password: 'pass123',
    });

    const userRow = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`)
      .bind('brute@test.local')
      .first<{ id: string }>();

    // Insert token with correct hash for code "999999"
    const code = '999999';
    const email = 'brute@test.local';
    const data = new TextEncoder().encode(code + email);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const tokenHash = Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    await env.DB.prepare(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, is_used, verify_attempts, created_at)
       VALUES ('tok-brute', ?, ?, ?, 0, 0, datetime('now'))`,
    )
      .bind(userRow!.id, tokenHash, expiresAt)
      .run();

    // 5 wrong guesses
    for (let i = 0; i < 5; i++) {
      await postJson('/auth/reset-password', {
        email: 'brute@test.local',
        code: '000000',
        newPassword: 'whatever',
      });
    }

    // Now even the correct code should fail (token exhausted)
    const res = await postJson('/auth/reset-password', {
      email: 'brute@test.local',
      code: '999999',
      newPassword: 'whatever',
    });
    expect(res.status).toBe(400);

    const body = await res.json<AuthErrorResponse>();
    expect(body.reason).toBe('INVALID_OR_EXPIRED_CODE');
  });
});
