/** Real D1, HTTP authorization, durable review, and atomic publication boundaries. */
import {
  type GameWordGame,
  type WordSubmissionAction,
  wordSubmissionActionSchema,
  wordSubmissionAgentSchema,
  wordSubmissionAgentsSchema,
  wordSubmissionBatchSchema,
  type WordSubmissionInput,
  wordSubmissionSettingsSchema,
  wordSubmissionValidationSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { env, introspectWorkflowInstance, SELF } from 'cloudflare:test';
import { NonRetryableError } from 'cloudflare:workflows';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { createRowCountingDb } from '../../../../test/rowCountingDb';
import { getOrCreateDecryptoWordSelection } from '../../../games/decrypto/wordSelection';
import { dealDrawbluffWords } from '../../../games/drawbluff/wordDeal';
import { getOrCreateFibWordSelection } from '../../../games/fibking/wordSelection';
import { sha256Hex } from '../../../platform/crypto/sha256Hex';
import {
  authenticateSubmissionToken,
  createSubmissionAgent,
  deleteSubmissionAgent,
  listSubmissionAgents,
  rotateSubmissionCredential,
  setSubmissionAgentStatus,
  updateSubmissionAgent,
} from '../credentials';
import { storeSubmission, validateSubmission } from '../ingestion';
import { applySubmissionAction, failSubmissionReviewItem } from '../operations';
import { readSubmissionBatch } from '../repository';
import { readSubmissionSettings } from '../settings';

const candidate = {
  word: '大熊猫',
  category: 'testCategory',
  difficulty: 'easy',
  potentialIssues: [],
};
const batchWords = [
  '长颈鹿',
  '大象',
  '老虎',
  '狮子',
  '猴子',
  '松鼠',
  '熊猫',
  '猎豹',
  '海豚',
  '鲸鱼',
  '鲨鱼',
  '章鱼',
  '水母',
  '螃蟹',
  '龙虾',
  '蝴蝶',
  '蜜蜂',
  '蜻蜓',
  '蚂蟥',
  '蜘蛛',
  '蜗牛',
  '乌龟',
  '野兔',
  '青蛙',
  '孔雀',
  '麻雀',
  '鹦鹉',
  '鸵鸟',
  '斑马',
  '袋鼠',
];
const payload: WordSubmissionInput = {
  schemaVersion: 1,
  game: 'drawguess',
  items: [{ clientItemId: 'panda', content: candidate }],
};
const checks = {
  isConcreteAndDrawable: true,
  isSimplifiedChinese: true,
  isLengthValid: true,
  isCategoryAccurate: true,
  isAppropriate: true,
  isUnambiguous: true,
  isHintCorrect: true,
};
async function agent(
  dailyQuota = 100,
  pendingQuota = 100,
  games: GameWordGame[] = ['drawguess', 'undercover', 'fibking'],
) {
  return createSubmissionAgent(env.DB, {
    name: 'Personal agent',
    description: 'Test fixture',
    games,
    dailyQuota,
    pendingQuota,
    expiresInDays: 30,
  });
}
function request(path: string, token: string, body?: unknown, key = crypto.randomUUID()) {
  return SELF.fetch(`https://test.invalid${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
      'CF-Connecting-IP': '127.0.0.1',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
async function submit(token: string, input = payload, key?: string) {
  const response = await request('/v1/word-submissions', token, input, key);
  expect(response.status).toBe(202);
  return wordSubmissionBatchSchema.parse(await response.json());
}
function action(
  batch: Awaited<ReturnType<typeof submit>>,
  kind: WordSubmissionAction['action'],
  reason = '',
  id = crypto.randomUUID(),
): WordSubmissionAction {
  return {
    id,
    action: kind,
    reason,
    items: batch.items.map((item) => ({
      id: item.id,
      contentHash: item.contentHash,
      revision: item.revision,
    })),
  };
}
/** Review only accepts endorsed items; fresh batches go through endorsement first. */
async function endorse(batch: Awaited<ReturnType<typeof submit>>) {
  await applySubmissionAction(env, batch.id, action(batch, 'endorse', '人工批准进入审核。'));
  return readSubmissionBatch(env.DB, batch.id);
}
function modelReview(passed = true, words = [candidate.word]) {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      // Echo only the candidates this call actually requested: the provider
      // rejects a response whose review count differs from the request.
      const requestBody = z
        .object({
          contents: z.array(z.object({ parts: z.array(z.object({ text: z.string() })) })),
        })
        .parse(JSON.parse(z.string().parse(init?.body)));
      const material = z
        .object({
          candidates: z.array(z.strictObject({ word: z.string(), pinyinInitials: z.string() })),
        })
        .parse(JSON.parse(z.string().parse(requestBody.contents[0]?.parts[0]?.text)));
      const requested = material.candidates
        .map(({ word }) => word)
        .filter((word) => words.includes(word));
      return Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    reviews: requested.map((word) => ({
                      word,
                      qualityChecks: { ...checks, isConcreteAndDrawable: passed },
                      reason: passed ? '外形明确，适合绘画猜词。' : '不适合本次题库。',
                    })),
                  }),
                },
              ],
            },
          },
        ],
      });
    }),
  );
}

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM word_submission_control_events'),
    env.DB.prepare('DELETE FROM word_submission_events'),
    env.DB.prepare('DELETE FROM word_submission_actions'),
    env.DB.prepare('DELETE FROM word_submission_items'),
    env.DB.prepare('DELETE FROM word_submission_batches'),
    env.DB.prepare('DELETE FROM word_submission_daily_usage'),
    env.DB.prepare('DELETE FROM word_submission_credentials'),
    env.DB.prepare('DELETE FROM word_submission_agents'),
    env.DB.prepare('DELETE FROM word_submission_evidence_requests'),
    env.DB.prepare('DELETE FROM editorial_model_requests'),
    env.DB.prepare('DELETE FROM drawguess_words'),
    env.DB.prepare('DELETE FROM drawbluff_words'),
    env.DB.prepare('DELETE FROM drawbluff_word_packs'),
    env.DB.prepare('DELETE FROM decrypto_words'),
    env.DB.prepare('DELETE FROM undercover_word_pairs'),
    env.DB.prepare('DELETE FROM fib_round_word_selections'),
    env.DB.prepare('DELETE FROM fib_word_sequence'),
    env.DB.prepare('DELETE FROM fib_words'),
    env.DB.prepare(`UPDATE word_submission_limits SET accepting = 1, pending_count = 0,
      submitted_today = 0, submission_day = '' WHERE id = 1`),
    env.DB.prepare('DELETE FROM word_submission_control_events'),
  ]);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Unexpected provider HTTP')));
});
afterEach(() => vi.unstubAllGlobals());

describe('External word submissions', () => {
  it('generates, reviews, publishes and deals a Drawbluff prompt', async () => {
    // Generation draws a random length band; the fake model answers inside the requested one,
    // with the half-width punctuation models often write.
    const promptByBandMin = new Map([
      [2, '憋屁!'],
      [5, '被门夹了脚?'],
      [10, '大熊猫偷吃了外卖,还给了差评'],
    ]);
    const textByPrompt = new Map([
      ['憋屁!', '憋屁！'],
      ['被门夹了脚?', '被门夹了脚？'],
      ['大熊猫偷吃了外卖,还给了差评', '大熊猫偷吃了外卖，还给了差评'],
    ]);
    let word = '';
    const response = (content: unknown) =>
      Response.json({
        candidates: [
          { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(content) }] } },
        ],
      });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
        const request = z
          .object({
            contents: z.array(z.object({ parts: z.array(z.object({ text: z.string() })) })),
          })
          .parse(JSON.parse(z.string().parse(init?.body)));
        const { targetLength } = z
          .object({ targetLength: z.object({ min: z.number() }) })
          .parse(JSON.parse(z.string().parse(request.contents[0]?.parts[0]?.text)));
        word = z.string().parse(promptByBandMin.get(targetLength.min));
        return response({ candidates: [{ word, category: 'animals', potentialIssues: [] }] });
      }),
    );
    const runId = crypto.randomUUID();
    const supplyId = crypto.randomUUID();
    await using supply = await introspectWorkflowInstance(env.DRAWBLUFF_WORD_SUPPLY, supplyId);
    await supply.modify(async (modifier) => {
      await modifier.disableSleeps();
      await modifier.mockStepResult({ name: 'enabled' }, true);
    });
    await env.DRAWBLUFF_WORD_SUPPLY.create({
      id: supplyId,
      params: { day: new Date().toISOString().slice(0, 10), runId, category: 'animals' },
    });
    await supply.waitForStatus('complete');
    expect(await supply.getOutput()).toEqual({ status: 'complete', stored: 1 });
    const batch = await readSubmissionBatch(env.DB, runId);
    const text = z.string().parse(textByPrompt.get(word));
    expect(batch.items[0]).toMatchObject({
      status: 'pending',
      title: text,
      content: { word: text },
    });
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawbluff_words').first()).toEqual({
      count: 0,
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async () =>
        response({
          reviews: [
            {
              word,
              reason: '画面明确，动物拟人好笑。',
              qualityChecks: {
                isDrawable: true,
                isUnderstandable: true,
                isCategoryAccurate: true,
                isAppropriate: true,
                isPlayfulOriginalPrompt: true,
              },
            },
          ],
        }),
      ),
    );
    const reviewId = crypto.randomUUID();
    await using review = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, reviewId);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', reviewId));
    await review.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(reviewed.items[0]?.status).toBe('passed');
    // Items reviewed before display text kept full-width punctuation hold the folded form.
    await env.DB.prepare(
      `UPDATE word_submission_items
       SET verified_material_json = json_set(verified_material_json, '$.word', ?) WHERE id = ?`,
    )
      .bind(word, reviewed.items[0]?.id)
      .run();
    await applySubmissionAction(env, batch.id, action(reviewed, 'publish'));
    expect(
      await dealDrawbluffWords({
        db: env.DB,
        participantUserIds: [],
        usedWords: [],
        count: 1,
        includesAdultWords: false,
      }),
    ).toEqual([text]);
  });

  it.each(['PATCH', 'DELETE'])(
    'permits browser preflight for administrator authorization %s commands',
    async (method) => {
      const response = await SELF.fetch(
        'https://test.invalid/admin/word-submissions/agents/20000000-0000-4000-8000-000000000001',
        {
          method: 'OPTIONS',
          headers: {
            Origin: 'https://werewolfgamejudge.pages.dev',
            'Access-Control-Request-Method': method,
            'Access-Control-Request-Headers': 'x-admin-token,content-type',
          },
        },
      );
      expect(response.status).toBe(204);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Access-Control-Allow-Methods')?.split(',')).toContain(method);
      expect(response.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain(
        'x-admin-token',
      );
    },
  );

  it('edits authorization parameters on the existing key without resetting usage or expiry by default', async () => {
    const issued = await agent();
    await submit(issued.token);
    await submit(issued.token, {
      ...payload,
      items: [{ clientItemId: 'giraffe', content: { ...candidate, word: '长颈鹿' } }],
    });
    const input = {
      name: 'Muse updated',
      description: '个人投稿',
      games: ['undercover'],
      dailyQuota: 2,
      pendingQuota: 2,
    };
    const send = (body: unknown, authenticated = true) =>
      SELF.fetch(`https://test.invalid/admin/word-submissions/agents/${issued.agent.id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...(authenticated
            ? { 'X-Admin-Token': env.ADMIN_PASSWORD }
            : { Authorization: `Bearer ${issued.token}` }),
        },
        body: JSON.stringify(body),
      });
    expect((await send(input, false)).status).toBe(401);
    expect((await send({ ...input, dailyQuota: 0 })).status).toBe(400);
    expect((await send({ ...input, pendingQuota: 1 })).status).toBe(409);
    const response = await send(input);
    expect(response.status).toBe(200);
    const updated = wordSubmissionAgentSchema.parse(await response.json());
    expect(updated).toMatchObject({
      ...input,
      pending: 2,
      submittedToday: 2,
      credential: issued.agent.credential,
    });
    expect((await request('/v1/word-submissions', issued.token, payload)).status).toBe(403);
    const before = Date.now();
    const renewed = await send({ ...input, games: ['drawguess'], expiresInDays: 90 });
    expect(renewed.status).toBe(200);
    const renewedAgent = wordSubmissionAgentSchema.parse(await renewed.json());
    expect(renewedAgent.credential?.id).toBe(issued.agent.credential?.id);
    expect(Date.parse(renewedAgent.credential?.expiresAt ?? '')).toBeGreaterThanOrEqual(
      before + 90 * 86_400_000,
    );
    expect((await request('/v1/word-submission-spec', issued.token)).status).toBe(200);
    expect(
      (
        await request('/v1/word-submissions', issued.token, {
          ...payload,
          items: [{ clientItemId: 'bear', content: { ...candidate, word: '北极熊' } }],
        })
      ).status,
    ).toBe(429);
    const audit = await env.DB.prepare(
      "SELECT action FROM word_submission_control_events WHERE action IN ('agent_updated', 'credential_expiry_changed') ORDER BY id",
    ).all();
    expect(audit.results.map((entry) => entry.action)).toEqual([
      'agent_updated',
      'agent_updated',
      'credential_expiry_changed',
    ]);
    await setSubmissionAgentStatus(env.DB, issued.agent.id, 'revoked');
    expect((await send(input)).status).toBe(409);
  });

  it('deletes only revoked authorizations from the list, retaining their submissions and audit history', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const remove = (authenticated = true) =>
      SELF.fetch(`https://test.invalid/admin/word-submissions/agents/${issued.agent.id}`, {
        method: 'DELETE',
        headers: authenticated
          ? { 'X-Admin-Token': env.ADMIN_PASSWORD }
          : { Authorization: `Bearer ${issued.token}` },
      });
    expect((await remove(false)).status).toBe(401);
    expect((await remove()).status).toBe(409);
    await setSubmissionAgentStatus(env.DB, issued.agent.id, 'revoked');
    expect((await remove()).status).toBe(200);
    expect((await remove()).status).toBe(200);
    expect(await listSubmissionAgents(env.DB)).toEqual([]);
    expect(await readSubmissionBatch(env.DB, batch.id)).toEqual(batch);
    expect((await request('/v1/word-submission-spec', issued.token)).status).toBe(401);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM word_submission_control_events WHERE action = 'agent_deleted'",
      ).first(),
    ).toEqual({ count: 1 });
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM word_submission_credentials').first(),
    ).toEqual({ count: 1 });
    expect((await agent()).agent.id).not.toBe(issued.agent.id);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([100, 10000])(
    'keeps visible authorization queries and mutations bounded with %i deleted identities',
    async (size) => {
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO word_submission_agents (id, name, description, games_json, status, daily_quota,
        pending_quota, created_at, deleted_at)
      SELECT printf('90000000-0000-4000-8000-%012d', i), 'archived', '', '["drawguess"]', 'revoked',
        1, 1, '2099-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z' FROM n`,
      )
        .bind(size)
        .run();
      const issued = await agent();
      const measured = createRowCountingDb(env.DB);
      expect((await listSubmissionAgents(measured.db)).map((entry) => entry.id)).toEqual([
        issued.agent.id,
      ]);
      expect(measured.counts.rowsRead).toBeLessThan(50);
      measured.reset();
      await createSubmissionAgent(measured.db, {
        name: 'Second',
        description: '',
        games: ['drawguess'],
        dailyQuota: 100,
        pendingQuota: 100,
        expiresInDays: 30,
      });
      expect(measured.counts.rowsRead).toBeLessThan(60);
      expect(measured.counts.rowsWritten).toBeLessThan(20);
      measured.reset();
      await updateSubmissionAgent(measured.db, issued.agent.id, {
        name: 'Edited',
        description: '',
        games: ['drawguess'],
        dailyQuota: 100,
        pendingQuota: 100,
      });
      expect(measured.counts.rowsRead).toBeLessThan(60);
      expect(measured.counts.rowsWritten).toBeLessThan(20);
      await setSubmissionAgentStatus(env.DB, issued.agent.id, 'revoked');
      measured.reset();
      await deleteSubmissionAgent(measured.db, issued.agent.id);
      expect(measured.counts.rowsRead).toBeLessThan(30);
      expect(measured.counts.rowsWritten).toBeLessThan(20);
    },
  );

  it('serves the empty submission workspace reads through the authenticated HTTP routes', async () => {
    const responses = await Promise.all(
      ['settings', 'agents'].map((path) =>
        SELF.fetch(`https://test.invalid/admin/word-submissions/${path}`, {
          headers: { 'X-Admin-Token': env.ADMIN_PASSWORD },
        }),
      ),
    );
    for (const response of responses) expect(response.status).toBe(200);
    const [settings, agents] = await Promise.all(responses.map((response) => response.json()));
    expect(wordSubmissionSettingsSchema.parse(settings)).toMatchObject({
      accepting: true,
      pending: 0,
      awaitingReview: 0,
      awaitingPublication: 0,
    });
    expect(wordSubmissionAgentsSchema.parse(agents)).toEqual({ agents: [] });
  });

  it('splits the model budget by operation on the settings read', async () => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO editorial_model_requests (id, owner, model, operation, claimed_at)
         VALUES ('gen-1', 'fibking', 'model', 'generation', datetime('now'))`,
      ),
      env.DB.prepare(
        `INSERT INTO editorial_model_requests (id, owner, model, operation, claimed_at)
         VALUES ('rev-1', 'undercover', 'model', 'review', datetime('now'))`,
      ),
    ]);
    const response = await SELF.fetch('https://test.invalid/admin/word-submissions/settings', {
      headers: { 'X-Admin-Token': env.ADMIN_PASSWORD },
    });
    expect(response.status).toBe(200);
    const parsed = wordSubmissionSettingsSchema.parse(await response.json());
    expect(parsed.modelBudget.byOperation).toEqual({
      generation: { dailyUsed: 1, monthlyUsed: 1 },
      review: { dailyUsed: 1, monthlyUsed: 1 },
    });
    // The split partitions the same totals the settings already show.
    expect(parsed.modelBudget.dailyUsed).toBe(2);
    expect(parsed.modelBudget.monthlyUsed).toBe(2);
  });

  it('authenticates separate scopes and never stores or returns raw tokens on reads', async () => {
    const issued = await agent();
    expect(await (await request('/v1/word-submission-spec', issued.token)).json()).toMatchObject({
      schemaVersion: 1,
      allowedGames: ['drawguess', 'undercover', 'fibking'],
    });
    expect((await request('/v1/word-submission-spec', env.ADMIN_PASSWORD)).status).toBe(401);
    expect((await request('/admin/word-submissions/agents', issued.token)).status).toBe(401);
    const stored = await env.DB.prepare(
      'SELECT token_hash, prefix FROM word_submission_credentials',
    ).first();
    expect(stored).toEqual({
      token_hash: await sha256Hex(issued.token),
      prefix: issued.token.slice(0, 12),
    });
    const read = await SELF.fetch('https://test.invalid/admin/word-submissions/agents', {
      headers: { 'X-Admin-Token': env.ADMIN_PASSWORD },
    });
    expect(read.status).toBe(200);
    const text = await read.text();
    expect(text).not.toContain(issued.token);
    const body: unknown = JSON.parse(text);
    expect(wordSubmissionAgentsSchema.parse(body).agents).toEqual([issued.agent]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('enforces game scope, expiry, revocation, and owner-only results', async () => {
    const first = await agent();
    const batch = await submit(first.token);
    const second = await createSubmissionAgent(env.DB, {
      name: 'Other',
      description: '',
      games: ['undercover'],
      dailyQuota: 10,
      pendingQuota: 10,
      expiresInDays: 30,
    });
    expect((await request('/v1/word-submissions', second.token, payload)).status).toBe(403);
    expect((await request(`/v1/word-submissions/${batch.id}`, second.token)).status).toBe(404);
    await env.DB.prepare(
      "UPDATE word_submission_credentials SET expires_at = '2000-01-01T00:00:00.000Z' WHERE agent_id = ?",
    )
      .bind(first.agent.id)
      .run();
    expect((await request('/v1/word-submission-spec', first.token)).status).toBe(401);
    await env.DB.prepare("UPDATE word_submission_agents SET status = 'revoked' WHERE id = ?")
      .bind(second.agent.id)
      .run();
    expect((await request('/v1/word-submission-spec', second.token)).status).toBe(403);
  });

  it('audits credential lifecycle and intake changes transactionally without recording raw secrets', async () => {
    const issued = await agent();
    const replacement = await rotateSubmissionCredential(env.DB, issued.agent.id, 30);
    await setSubmissionAgentStatus(env.DB, issued.agent.id, 'paused');
    await setSubmissionAgentStatus(env.DB, issued.agent.id, 'active');
    await setSubmissionAgentStatus(env.DB, issued.agent.id, 'revoked');
    const response = await SELF.fetch('https://test.invalid/admin/word-submissions/settings', {
      method: 'POST',
      headers: { 'X-Admin-Token': env.ADMIN_PASSWORD, 'Content-Type': 'application/json' },
      body: JSON.stringify({ accepting: false }),
    });
    expect(response.status).toBe(200);
    const audit = await env.DB.prepare(
      'SELECT action, actor, details_json FROM word_submission_control_events ORDER BY id',
    ).all();
    expect(audit.results.map((entry) => entry.action)).toEqual([
      'agent_created',
      'credential_issued',
      'credential_issued',
      'agent_status_changed',
      'agent_status_changed',
      'agent_status_changed',
      'intake_changed',
    ]);
    expect(audit.results.every((entry) => entry.actor === 'shared-admin')).toBe(true);
    expect(JSON.stringify(audit.results)).not.toContain(issued.token);
    expect(JSON.stringify(audit.results)).not.toContain(replacement.token);
    expect((await request('/v1/word-submission-spec', replacement.token)).status).toBe(403);
  });

  it('replays a batch without another quota charge and rejects a changed payload for the same key', async () => {
    const issued = await agent(1, 1);
    const key = crypto.randomUUID();
    const batch = await submit(issued.token, payload, key);
    const replay = await submit(issued.token, payload, key);
    expect(replay).toEqual(batch);
    const changed = {
      ...payload,
      items: [{ clientItemId: 'other', content: { ...candidate, word: '长颈鹿' } }],
    };
    expect((await request('/v1/word-submissions', issued.token, changed, key)).status).toBe(409);
    expect(
      await env.DB.prepare('SELECT submitted_count FROM word_submission_daily_usage').first(),
    ).toEqual({ submitted_count: 1 });
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('serializes competing quota claims and preserves quota across credential replacement', async () => {
    const issued = await agent(1, 1);
    const responses = await Promise.all([
      request('/v1/word-submissions', issued.token, payload),
      request('/v1/word-submissions', issued.token, payload),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([202, 429]);
    const replacement = await rotateSubmissionCredential(env.DB, issued.agent.id, 30);
    expect((await request('/v1/word-submission-spec', issued.token)).status).toBe(401);
    expect((await request('/v1/word-submissions', replacement.token, payload)).status).toBe(429);
    expect(
      await env.DB.prepare(
        'SELECT pending_count, submitted_today FROM word_submission_limits',
      ).first(),
    ).toEqual({ pending_count: 1, submitted_today: 1 });
  });

  it('coalesces concurrent exact submissions into one batch and one quota charge', async () => {
    const issued = await agent(1, 1);
    const key = crypto.randomUUID();
    const responses = await Promise.all([
      submit(issued.token, payload, key),
      submit(issued.token, payload, key),
    ]);
    expect(responses[0]).toEqual(responses[1]);
    expect(
      await env.DB.prepare(
        'SELECT submitted_today, pending_count FROM word_submission_limits',
      ).first(),
    ).toEqual({ submitted_today: 1, pending_count: 1 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rechecks paused or expired authorization inside the quota transaction', async () => {
    const issued = await agent();
    const principal = await authenticateSubmissionToken(env.DB, `Bearer ${issued.token}`);
    const validated = await validateSubmission(env.DB, payload, principal);
    await env.DB.prepare("UPDATE word_submission_agents SET status = 'paused' WHERE id = ?")
      .bind(issued.agent.id)
      .run();
    await expect(
      storeSubmission(env.DB, payload, principal, crypto.randomUUID(), 'hash', validated.items),
    ).rejects.toThrow('SUBMISSION_AGENT_NOT_ACTIVE');
    await env.DB.prepare("UPDATE word_submission_agents SET status = 'active' WHERE id = ?")
      .bind(issued.agent.id)
      .run();
    await env.DB.prepare(
      "UPDATE word_submission_credentials SET expires_at = '2000-01-01T00:00:00.000Z' WHERE agent_id = ?",
    )
      .bind(issued.agent.id)
      .run();
    await expect(
      storeSubmission(env.DB, payload, principal, crypto.randomUUID(), 'hash', validated.items),
    ).rejects.toThrow();
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM word_submission_batches').first(),
    ).toEqual({ count: 0 });
    expect((await readSubmissionSettings(env.DB)).submittedToday).toBe(0);
  });

  it('charges duplicates toward the exact 1000-item global daily ceiling across principals', async () => {
    const issued = await agent(1000, 1000);
    const items = Array.from({ length: 30 }, (_, index) => ({
      clientItemId: `item-${index}`,
      content: candidate,
    }));
    for (let index = 0; index < 33; index++) await submit(issued.token, { ...payload, items });
    await submit(issued.token, { ...payload, items: items.slice(0, 10) });
    expect(await readSubmissionSettings(env.DB)).toMatchObject({
      submittedToday: 1000,
      pending: 1,
    });
    const other = await agent(1000, 1000);
    expect((await request('/v1/word-submissions', other.token, payload)).status).toBe(429);
    expect((await readSubmissionSettings(env.DB)).submittedToday).toBe(1000);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('enforces the exact 5000-item global unresolved ceiling and releases capacity on dismissal', async () => {
    for (let index = 0; index < 5; index++) {
      const historical = await agent(1000, 1000);
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO word_submission_batches
        (id, agent_id, game, idempotency_key, request_hash, created_at)
        VALUES (?, ?, 'drawguess', ?, 'historical', '2020-01-01T00:00:00.000Z')`,
      )
        .bind(id, historical.agent.id, id)
        .run();
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (
        SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?
      ) INSERT INTO word_submission_items
        (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status)
        SELECT ? || ':' || i, ?, 'drawguess', 'item-' || i, 'historical-' || (? + i),
          printf('%064x', ? + i), '历史词语', 'testCategory', '{}', 'pending' FROM n`,
      )
        .bind(index === 4 ? 999 : 1000, id, id, index * 1000, index * 1000)
        .run();
    }
    const issued = await agent();
    const batch = await submit(issued.token);
    expect((await readSubmissionSettings(env.DB)).pending).toBe(5000);
    const fresh = {
      ...payload,
      items: [{ clientItemId: 'other', content: { ...candidate, word: '长颈鹿' } }],
    };
    expect((await request('/v1/word-submissions', issued.token, fresh)).status).toBe(429);
    await applySubmissionAction(env, batch.id, action(batch, 'dismiss', '关闭候选释放容量'));
    await submit(issued.token, fresh);
    expect((await readSubmissionSettings(env.DB)).pending).toBe(5000);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects a category that is not a D1 category with a readable reason', async () => {
    const issued = await agent();
    const unknown = {
      ...payload,
      items: [{ clientItemId: 'unknown', content: { ...candidate, category: 'missingCategory' } }],
    };
    const validation = await request('/v1/word-submissions/validate', issued.token, unknown);
    expect(validation.status).toBe(200);
    expect(await validation.json()).toMatchObject({
      items: [
        {
          clientItemId: 'unknown',
          status: 'invalid',
          reason: `category "missingCategory" does not exist in ${payload.game}`,
        },
      ],
    });
    expect((await request('/v1/word-submissions', issued.token, unknown)).status).toBe(422);
  });

  it('separates invalid content from provider failures and bounds request bytes', async () => {
    const issued = await agent();
    const invalid = {
      ...payload,
      items: [{ clientItemId: 'bad', content: { ...candidate, word: '<script>' } }],
    };
    const validation = await request('/v1/word-submissions/validate', issued.token, invalid);
    expect(validation.status).toBe(200);
    expect(await validation.json()).toMatchObject({ items: [{ status: 'invalid' }] });
    expect((await request('/v1/word-submissions', issued.token, invalid)).status).toBe(422);
    const invalidInitials = {
      ...payload,
      items: [
        { clientItemId: 'panda', content: candidate },
        { clientItemId: 'unreadable', content: { ...candidate, word: '㐀㐁' } },
      ],
    };
    const invalidInitialsResult = wordSubmissionValidationSchema.parse(
      await (await request('/v1/word-submissions/validate', issued.token, invalidInitials)).json(),
    );
    // A word without a derivable hint is one invalid item; the rest of the batch is unaffected.
    const byClientId = new Map(
      invalidInitialsResult.items?.map((item) => [item.clientItemId, item]) ?? [],
    );
    expect(byClientId.get('panda')?.status).not.toBe('invalid');
    expect(byClientId.get('unreadable')?.status).toBe('invalid');
    expect(byClientId.get('unreadable')?.reason).toContain('拼音首字母');
    expect(byClientId.get('unreadable')?.reason).toContain('㐀㐁');
    expect((await request('/v1/word-submissions', issued.token, invalidInitials)).status).toBe(422);
    expect(
      (await request('/v1/word-submissions', issued.token, { ...payload, unknown: true })).status,
    ).toBe(400);
    const large = { ...payload, padding: 'x'.repeat(128 * 1024) };
    expect((await request('/v1/word-submissions', issued.token, large)).status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('canonicalizes reversed pairs and deduplicates content across agents without revealing the owner', async () => {
    const issued = await agent();
    const pair = {
      wordA: '牛奶',
      wordB: '豆浆',
      category: 'otherTestCategory',
      commonTraits: ['可以饮用', '早餐常见'],
      differences: ['主要原料不同', '来源不同'],
      potentialIssues: [],
    };
    const input: WordSubmissionInput = {
      schemaVersion: 1,
      game: 'undercover',
      items: [{ clientItemId: 'pair', content: pair }],
    };
    const first = await submit(issued.token, input);
    const other = await agent();
    const duplicate = await submit(other.token, {
      ...input,
      items: [
        { clientItemId: 'reverse', content: { ...pair, wordA: pair.wordB, wordB: pair.wordA } },
      ],
    });
    expect(first.items[0]?.status).toBe('pending');
    expect(duplicate.items[0]?.status).toBe('duplicate');
    expect(duplicate.items[0]?.duplicateOf).toBe('previous-submission');
    expect(JSON.stringify(duplicate)).not.toContain(issued.agent.id);
  });

  it('pauses new intake without blocking exact replays or reading existing submissions', async () => {
    const issued = await agent();
    const key = crypto.randomUUID();
    const batch = await submit(issued.token, payload, key);
    await env.DB.prepare('UPDATE word_submission_limits SET accepting = 0 WHERE id = 1').run();
    expect((await request('/v1/word-submissions', issued.token, payload)).status).toBe(503);
    expect((await submit(issued.token, payload, key)).id).toBe(batch.id);
    expect((await request(`/v1/word-submissions/${batch.id}`, issued.token)).status).toBe(200);
  });

  it('reviews without publishing, then publishes atomically and retires without deleting seen history', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const id = crypto.randomUUID();
    modelReview();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(reviewed.items[0]?.status).toBe('passed');
    expect(fetch).toHaveBeenCalledOnce();
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
    const publish = action(reviewed, 'publish');
    await Promise.all([
      applySubmissionAction(env, batch.id, publish),
      applySubmissionAction(env, batch.id, publish),
    ]);
    const inventory = await env.DB.prepare(
      'SELECT id, draw_ordinal, status FROM drawguess_words',
    ).first<{ id: string; draw_ordinal: number; status: string }>();
    expect(inventory?.status).toBe('active');
    expect(inventory?.draw_ordinal).toBeGreaterThan(0);
    await env.DB.prepare("INSERT INTO users (id) VALUES ('submission-reader')").run();
    await env.DB.prepare(
      "INSERT INTO word_seen (user_id, pool, seen) VALUES ('submission-reader', 'drawguess', ?)",
    )
      .bind(`,${inventory?.draw_ordinal},`)
      .run();
    const published = await readSubmissionBatch(env.DB, batch.id);
    await applySubmissionAction(
      env,
      batch.id,
      action(published, 'unpublish', '测试下架，保留编号和已见历史。'),
    );
    expect(
      await env.DB.prepare('SELECT id, draw_ordinal, status FROM drawguess_words').first(),
    ).toEqual({ ...inventory, status: 'disabled' });
    expect(
      await env.DB.prepare(
        "SELECT seen FROM word_seen WHERE user_id = 'submission-reader'",
      ).first(),
    ).toEqual({ seen: `,${inventory?.draw_ordinal},` });
    expect(
      await env.DB.prepare("SELECT members FROM word_draw_index WHERE pool = 'drawguess'").first(),
    ).toEqual({ members: ',' });
    expect(await readSubmissionSettings(env.DB)).toMatchObject({
      pending: 0,
      awaitingReview: 0,
      awaitingPublication: 0,
      failed: 0,
      published: 0,
    });
  });

  it('rejects publishing a passed item whose word is already in the inventory', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const id = crypto.randomUUID();
    modelReview();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(reviewed.items[0]?.status).toBe('passed');
    const identity = reviewed.items[0]?.identity;
    if (identity === undefined) throw new Error('Expected a passed item identity');
    // The word entered the library after review (for example via another
    // batch), so this publication must be refused instead of duplicating it.
    await env.DB.prepare(
      `INSERT INTO drawguess_words
        (id, word, category, difficulty, status, created_at, disabled_at)
        VALUES (?, ?, ?, ?, 'active', ?, NULL)`,
    )
      .bind(identity, candidate.word, candidate.category, 'easy', new Date().toISOString())
      .run();
    await expect(applySubmissionAction(env, batch.id, action(reviewed, 'publish'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE_OR_NOT_ELIGIBLE',
    );
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('passed');
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 1,
    });
  });

  it('reviews a 6-item intake in groups of 1, charging exactly six model requests', async () => {
    const issued = await agent();
    const batch = await submit(issued.token, {
      ...payload,
      items: [...'一二三四五六'].map((suffix, index) => ({
        clientItemId: `group-${index}`,
        content: { ...candidate, word: `测试${suffix}` },
      })),
    });
    expect(batch.items).toHaveLength(6);
    const groupSizes: number[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
        const requestBody = z
          .object({
            contents: z.array(z.object({ parts: z.array(z.object({ text: z.string() })) })),
          })
          .parse(JSON.parse(z.string().parse(init?.body)));
        const material = z
          .object({
            candidates: z.array(z.strictObject({ word: z.string(), pinyinInitials: z.string() })),
          })
          .parse(JSON.parse(z.string().parse(requestBody.contents[0]?.parts[0]?.text)));
        groupSizes.push(material.candidates.length);
        return Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      reviews: material.candidates.map(({ word }) => ({
                        word,
                        reason: '模拟审核通过，仅验证分组和记账。',
                        qualityChecks: checks,
                      })),
                    }),
                  },
                ],
              },
            },
          ],
        });
      }),
    );
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await instance.modify((modifier) => modifier.disableSleeps());
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(groupSizes).toEqual([1, 1, 1, 1, 1, 1]);
    expect(reviewed.items.every((item) => item.status === 'passed')).toBe(true);
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({ count: 6 });
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
  });

  it('rejects an entire stale publication selection without publishing its still-eligible items', async () => {
    const issued = await agent();
    const batch = await submit(issued.token, {
      ...payload,
      items: [
        ...payload.items,
        { clientItemId: 'giraffe', content: { ...candidate, word: '长颈鹿' } },
      ],
    });
    const id = crypto.randomUUID();
    modelReview(true, [candidate.word, '长颈鹿']);
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    await applySubmissionAction(
      env,
      batch.id,
      action(
        {
          ...reviewed,
          items: reviewed.items.slice(0, 1),
        },
        'dismiss',
        '已核对，关闭此候选',
      ),
    );
    await expect(applySubmissionAction(env, batch.id, action(reviewed, 'publish'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE',
    );
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
    const valid = await readSubmissionBatch(env.DB, batch.id);
    const onlyPassed = { ...valid, items: valid.items.filter((item) => item.status === 'passed') };
    const results = await Promise.allSettled([
      applySubmissionAction(env, batch.id, action(onlyPassed, 'publish')),
      applySubmissionAction(env, batch.id, action(onlyPassed, 'publish')),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 1,
    });
    expect(
      (await readSubmissionBatch(env.DB, batch.id)).items.map((item) => item.status).sort(),
    ).toEqual(['dismissed', 'published']);
  });

  it.each([
    { period: 'daily', count: 7, age: 0, limit: 8 },
    { period: 'monthly', count: 119, age: 2, limit: 120 },
  ])(
    'continues administrator review at the shared $period model ceiling',
    async ({ count, age, limit }) => {
      const issued = await agent();
      const batch = await submit(issued.token);
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (
      SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?
    ) INSERT INTO editorial_model_requests (id, owner, model, claimed_at)
      SELECT 'automatic-' || i, 'undercover', 'test-model', ? FROM n`,
      )
        .bind(count, new Date(Date.now() - age * 86_400_000).toISOString())
        .run();
      const id = crypto.randomUUID();
      modelReview();
      await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
      const endorsed = await endorse(batch);
      await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
      await instance.waitForStatus('complete');
      const reviewed = await readSubmissionBatch(env.DB, batch.id);
      const nextId = crypto.randomUUID();
      await using next = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, nextId);
      await applySubmissionAction(env, batch.id, action(reviewed, 'review', '', nextId));
      await next.waitForStatus('complete');
      expect(
        await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
      ).toEqual({ count: limit + 1 });
      expect(fetch).toHaveBeenCalledTimes(2);
      await applySubmissionAction(
        env,
        batch.id,
        action(await readSubmissionBatch(env.DB, batch.id), 'publish'),
      );
      expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('published');
    },
  );

  it.each([
    { period: 'daily', count: 8, age: 0 },
    { period: 'monthly', count: 120, age: 2 },
  ])(
    'reviews without a reason beyond the $period ceiling without bypassing its verdict or replaying HTTP',
    async ({ count, age }) => {
      const issued = await agent();
      const batch = await submit(issued.token);
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
       INSERT INTO editorial_model_requests (id, owner, model, claimed_at)
       SELECT 'automatic-' || i, 'fibking', 'test-model', ? FROM n`,
      )
        .bind(count, new Date(Date.now() - age * 86_400_000).toISOString())
        .run();
      const id = crypto.randomUUID();
      const endorsed = await endorse(batch);
      const input = action(endorsed, 'review', '', id);
      const url = `https://test.invalid/admin/word-submissions/batches/${batch.id}/actions`;
      const send = (body: WordSubmissionAction, authenticated = true) =>
        SELF.fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authenticated
              ? { 'X-Admin-Token': env.ADMIN_PASSWORD }
              : { Authorization: `Bearer ${issued.token}` }),
          },
          body: JSON.stringify(body),
        });
      expect((await send(input, false)).status).toBe(401);
      modelReview(false);
      await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
      expect((await send(input)).status).toBe(202);
      await instance.waitForStatus('complete');
      expect((await send(input)).status).toBe(202);
      expect((await send({ ...input, reason: 'different payload' })).status).toBe(409);
      const reviewed = await readSubmissionBatch(env.DB, batch.id);
      expect(reviewed.items[0]).toMatchObject({ status: 'rejected', review: { passed: false } });
      await expect(
        applySubmissionAction(env, batch.id, action(reviewed, 'publish')),
      ).rejects.toThrow();
      expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual(
        { count: 0 },
      );
      expect(
        await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
      ).toEqual({ count: count + 1 });
      expect(
        await env.DB.prepare(
          "SELECT action, reason FROM word_submission_events WHERE action_id = ? AND actor = 'shared-admin'",
        )
          .bind(id)
          .all(),
      ).toMatchObject({
        results: [{ action: 'review', reason: '' }],
      });
      expect(fetch).toHaveBeenCalledOnce();
    },
  );

  it('rejects force on non-review commands instead of changing publication eligibility', () => {
    const input = {
      id: crypto.randomUUID(),
      action: 'publish',
      reason: '',
      force: true,
      items: [{ id: crypto.randomUUID(), contentHash: 'a'.repeat(64), revision: 0 }],
    };
    expect(wordSubmissionActionSchema.safeParse(input).success).toBe(false);
  });

  it('reviews and publishes Undercover through its game-owned canonical identity and stable draw index', async () => {
    const issued = await agent();
    const pair = {
      wordA: '牛奶',
      wordB: '豆浆',
      category: 'otherTestCategory',
      commonTraits: ['可以饮用', '早餐常见'],
      differences: ['主要原料不同', '来源不同'],
      potentialIssues: [],
    };
    const batch = await submit(issued.token, {
      schemaVersion: 1,
      game: 'undercover',
      items: [{ clientItemId: 'pair', content: pair }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async () =>
        Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      reviews: [
                        {
                          wordA: pair.wordA,
                          wordB: pair.wordB,
                          commonTraits: pair.commonTraits,
                          differences: pair.differences,
                          reason: '双方均有共同描述和清晰差异。',
                          qualityChecks: {
                            isFamiliar: true,
                            hasSimilarFamiliarity: true,
                            hasSharedDescriptions: true,
                            hasDistinctDescriptions: true,
                            isNotSynonymOrSubset: true,
                            isPlayableBothWays: true,
                            isCategoryAccurate: true,
                            isAppropriate: true,
                            isFactuallyCertain: true,
                          },
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      ),
    );
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(reviewed.items[0]?.status).toBe('passed');
    await applySubmissionAction(env, batch.id, action(reviewed, 'publish'));
    const inventory = await env.DB.prepare(
      'SELECT id, draw_ordinal, status FROM undercover_word_pairs',
    ).first<{ id: string; draw_ordinal: number; status: string }>();
    expect(inventory).toMatchObject({ id: reviewed.items[0]?.identity, status: 'active' });
    expect(inventory?.draw_ordinal).toBeGreaterThan(0);
    await applySubmissionAction(
      env,
      batch.id,
      action(await readSubmissionBatch(env.DB, batch.id), 'unpublish', '保留编号下架'),
    );
    expect(
      await env.DB.prepare('SELECT id, draw_ordinal, status FROM undercover_word_pairs').first(),
    ).toEqual({ ...inventory, status: 'disabled' });
  });

  it.each([false, true])(
    'retrieves Fib evidence independently and publishes only after human confirmation (exhausted=%s)',
    async (exhausted) => {
      const issued = await agent();
      const definition = {
        coreMeaning: '荷花的别称，古人常在诗文中用来称呼荷花。',
        usageNote: '多见于古典诗文和书面描写，不是现代口语中的常用称呼。',
      };
      const batch = await submit(issued.token, {
        schemaVersion: 1,
        game: 'fibking',
        items: [
          {
            clientItemId: 'lotus',
            content: {
              word: '菡萏',
              category: 'testCategoryC',
              definition,
              references: [{ url: 'http://127.0.0.1/private', note: 'untrusted' }],
            },
          },
        ],
      });
      const url = 'https://dictionary.example/lotus';
      const proof = `菡萏：${definition.coreMeaning}`;
      const reviewReason =
        '资料支持这个词的释义，词面没有直接透露其含义，揭晓后具有讨论价值。'.repeat(4);
      if (exhausted) {
        await env.DB.prepare(
          `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 454)
         INSERT INTO word_submission_evidence_requests (id, claimed_at)
         SELECT 'previous-' || i, ? FROM n`,
        )
          .bind(new Date().toISOString())
          .run();
        await env.DB.prepare(
          `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 120)
         INSERT INTO editorial_model_requests (id, owner, model, claimed_at)
         SELECT 'previous-' || i, 'fibking', 'test-model', ? FROM n`,
        )
          .bind(new Date().toISOString())
          .run();
      }
      vi.stubGlobal(
        'fetch',
        vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
          const target =
            typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (target === 'https://api.tavily.com/search')
            return Response.json({
              results: [{ url, title: '独立词典', content: proof }],
              usage: { credits: 1 },
            });
          if (target === 'https://api.tavily.com/extract') {
            expect(typeof init?.body).toBe('string');
            if (typeof init?.body !== 'string')
              throw new Error('Expected serialized Tavily request');
            const extraction: unknown = JSON.parse(init.body);
            expect(extraction).toMatchObject({ urls: [url] });
            return Response.json({
              results: [{ url, raw_content: proof }],
              failed_results: [],
              usage: { credits: 1 },
            });
          }
          if (!target.startsWith('https://generativelanguage.googleapis.com/'))
            throw new Error('Unapproved provider URL');
          return Response.json({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    reviews: [
                      {
                        word: '菡萏',
                        reason: reviewReason,
                        qualityChecks: {
                          isEstablishedTerm: true,
                          isDefinitionAccurate: true,
                          isMeaningUnfamiliarToMostPlayers: true,
                          isMeaningDistinctFromLiteralReading: true,
                          hasMultiplePlausibleWrongDefinitions: true,
                          hasRevealValue: true,
                        },
                        evidenceIndex: 0,
                        evidenceQuote: 'source0quote0',
                      },
                    ],
                  }),
                },
              },
            ],
          });
        }),
      );
      const id = crypto.randomUUID();
      await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
      const endorsed = await endorse(batch);
      const command = action(endorsed, 'review', '', id);
      await applySubmissionAction(env, batch.id, command);
      await instance.waitForStatus('complete');
      const reviewed = await readSubmissionBatch(env.DB, batch.id);
      expect(reviewed.items[0]).toMatchObject({
        status: 'passed',
        review: { canOverride: true, passed: true, reason: reviewReason },
      });
      expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM fib_words').first()).toEqual({
        count: 0,
      });
      expect(
        await env.DB.prepare(
          'SELECT COUNT(*) AS count FROM word_submission_evidence_requests',
        ).first(),
      ).toEqual({ count: exhausted ? 456 : 2 });
      if (exhausted) {
        await applySubmissionAction(env, batch.id, command);
        expect(
          await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
        ).toEqual({ count: 121 });
      }
      expect(fetch).toHaveBeenCalledTimes(3);
      await applySubmissionAction(env, batch.id, action(reviewed, 'publish'));
      expect(await env.DB.prepare('SELECT word, status FROM fib_words').first()).toEqual({
        word: '菡萏',
        status: 'active',
      });
      const sequence = await env.DB.prepare('SELECT * FROM fib_word_sequence WHERE word = ?')
        .bind('菡萏')
        .first();
      expect(sequence).not.toBeNull();
      await applySubmissionAction(
        env,
        batch.id,
        action(await readSubmissionBatch(env.DB, batch.id), 'unpublish', '保留已见历史下架'),
      );
      expect(
        await env.DB.prepare('SELECT * FROM fib_word_sequence WHERE word = ?').bind('菡萏').first(),
      ).toEqual(sequence);
      expect(
        await env.DB.prepare('SELECT status FROM fib_words WHERE word = ?').bind('菡萏').first(),
      ).toEqual({ status: 'disabled' });
    },
  );

  it('isolates unavailable Fib sources and reviews later items using only extracted evidence', async () => {
    const issued = await agent();
    const definition = {
      coreMeaning: '荷花的别称，古人常在诗文中用来称呼荷花。',
      usageNote: '多见于古典诗文和书面描写，不是现代口语中的常用称呼。',
    };
    const batch = await submit(issued.token, {
      schemaVersion: 1,
      game: 'fibking',
      items: ['菡萏', '芙蕖'].map((word, index) => ({
        clientItemId: `fib-${index}`,
        content: { word, category: 'testCategoryC', definition, references: [] },
      })),
    });
    const firstUrl = 'https://dictionary.example/first';
    const secondUrl = 'https://dictionary.example/second';
    const failedUrl = 'https://dictionary.example/unavailable';
    const proof = `芙蕖：${definition.coreMeaning}`;
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
        const target =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (typeof init?.body !== 'string') throw new Error('Expected request body');
        if (target === 'https://api.tavily.com/search') {
          const first = init.body.includes('菡萏');
          return Response.json({
            results: (first ? [firstUrl] : [secondUrl, failedUrl]).map((url) => ({
              url,
              title: '独立词典',
              content: '搜索摘要不能替代提取正文。',
            })),
            usage: { credits: 1 },
          });
        }
        if (target === 'https://api.tavily.com/extract') {
          const extraction = z.object({ urls: z.array(z.string()) }).parse(JSON.parse(init.body));
          if (extraction.urls.length === 1 && extraction.urls[0] === firstUrl)
            return Response.json({
              results: [],
              failed_results: [{ url: firstUrl, error: 'Failed to retrieve content' }],
              usage: { credits: 1 },
            });
          expect(extraction.urls).toEqual([secondUrl, failedUrl]);
          return Response.json({
            results: [{ url: secondUrl, raw_content: proof }],
            failed_results: [{ url: failedUrl, error: 'Failed to retrieve content' }],
            usage: { credits: 1 },
          });
        }
        if (!target.startsWith('https://generativelanguage.googleapis.com/'))
          throw new Error('Unapproved provider URL');
        expect(init.body).toContain(proof);
        expect(init.body).not.toContain('搜索摘要不能替代提取正文');
        return Response.json({
          choices: [
            {
              finish_reason: 'stop',
              message: {
                content: JSON.stringify({
                  reviews: [
                    {
                      word: '芙蕖',
                      reason: '独立资料支持释义，词面不会直接透露答案。',
                      qualityChecks: {
                        isEstablishedTerm: true,
                        isDefinitionAccurate: true,
                        isMeaningUnfamiliarToMostPlayers: true,
                        isMeaningDistinctFromLiteralReading: true,
                        hasMultiplePlausibleWrongDefinitions: true,
                        hasRevealValue: true,
                      },
                      evidenceIndex: 0,
                      evidenceQuote: 'source0quote0',
                    },
                  ],
                }),
              },
            },
          ],
        });
      }),
    );
    const id = crypto.randomUUID();
    const endorsed = await endorse(batch);
    const command = action(endorsed, 'review', '', id);
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await applySubmissionAction(env, batch.id, command);
    await instance.waitForStatus('complete');

    const reviewed = await readSubmissionBatch(env.DB, batch.id);
    expect(reviewed.items[0]).toMatchObject({
      status: 'failed',
      failure: 'evidence:extractionFailed',
      review: null,
    });
    expect(reviewed.items[1]).toMatchObject({ status: 'passed', review: { passed: true } });
    expect(
      await env.DB.prepare('SELECT status FROM word_submission_actions WHERE id = ?')
        .bind(id)
        .first(),
    ).toEqual({
      status: 'failed',
    });
    expect(
      await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM word_submission_evidence_requests',
      ).first(),
    ).toEqual({
      count: 4,
    });
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({
      count: 1,
    });
    expect(await applySubmissionAction(env, batch.id, command)).toEqual({ id, status: 'failed' });
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM word_submission_events WHERE action_id = ? AND action = 'failed'",
      )
        .bind(id)
        .first(),
    ).toEqual({ count: 1 });
    expect(fetch).toHaveBeenCalledTimes(5);
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM fib_words').first()).toEqual({
      count: 0,
    });
  });

  it('accepts a successful preparation checkpoint created by the previous workflow version', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const item = batch.items[0];
    if (item === undefined) throw new Error('Expected submission item');
    const id = crypto.randomUUID();
    modelReview();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await instance.modify(async (modifier) => {
      await modifier.mockStepResult({ name: `prepare-${item.id}` }, JSON.stringify(item.content));
    });
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('passed');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('continues evidence past its former ceiling but does not retry a provider failure', async () => {
    const issued = await agent();
    const batch = await submit(issued.token, {
      schemaVersion: 1,
      game: 'fibking',
      items: [
        {
          clientItemId: 'lotus',
          content: {
            word: '菡萏',
            category: 'testCategoryC',
            references: [],
            definition: {
              coreMeaning: '荷花的别称，古人常在诗文中用来称呼荷花。',
              usageNote: '多见于古典诗文和书面描写，不是现代口语中的常用称呼。',
            },
          },
        },
      ],
    });
    await env.DB.prepare(
      `WITH RECURSIVE n(i) AS (
      SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 453
    ) INSERT INTO word_submission_evidence_requests (id, claimed_at)
      SELECT 'previous-' || i, ? FROM n`,
    )
      .bind(new Date().toISOString())
      .run();
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockImplementation(async (input) => {
        if (input === 'https://api.tavily.com/extract') throw new Error('Provider unavailable');
        expect(input).toBe('https://api.tavily.com/search');
        return Response.json({
          results: [
            {
              url: 'https://dictionary.example/lotus',
              title: '独立词典',
              content: '菡萏是荷花的别称。',
            },
          ],
          usage: { credits: 1 },
        });
      }),
    );
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('errored');
    const failed = await readSubmissionBatch(env.DB, batch.id);
    expect(failed.items[0]).toMatchObject({
      status: 'failed',
      failure: 'evidence:infrastructure_failure',
      review: null,
    });
    expect(
      await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM word_submission_evidence_requests',
      ).first(),
    ).toEqual({ count: 455 });
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({ count: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(applySubmissionAction(env, batch.id, action(failed, 'publish'))).rejects.toThrow();
    const approval = action(failed, 'approve');
    await applySubmissionAction(env, batch.id, approval);
    await applySubmissionAction(env, batch.id, approval);
    const approved = await readSubmissionBatch(env.DB, batch.id);
    expect(approved.items[0]).toMatchObject({
      status: 'passed',
      approvalReason: '',
      failure: failed.items[0]?.failure,
      review: null,
    });
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM fib_words').first()).toEqual({
      count: 0,
    });
    await expect(applySubmissionAction(env, batch.id, action(failed, 'publish'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE',
    );
    await applySubmissionAction(env, batch.id, action(approved, 'publish'));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(
      await env.DB.prepare(
        'SELECT review_json, verified_material_json FROM word_submission_items WHERE batch_id = ?',
      )
        .bind(batch.id)
        .first(),
    ).toEqual({ review_json: null, verified_material_json: null });
    expect(
      await env.DB.prepare(
        'SELECT action, actor, reason FROM word_submission_events WHERE action_id = ?',
      )
        .bind(approval.id)
        .all(),
    ).toMatchObject({
      results: [{ action: 'approve', actor: 'shared-admin', reason: '' }],
    });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id) VALUES ('human-fib-player')"),
      env.DB.prepare(`INSERT INTO rooms (id, code, game_type, host_user_id, creation_id,
        config_json, status, created_at, updated_at) VALUES ('human-fib-room', '9012', 'fibking',
        'human-fib-player', 'human-fib-creation', '{}', 'active',
        '2026-11-14T00:00:00.000Z', '2026-11-14T00:00:00.000Z')`),
    ]);
    const selection = await getOrCreateFibWordSelection({
      db: env.DB,
      roomIdentity: {
        roomId: 'human-fib-room',
        roomCode: '9012',
        creationId: 'human-fib-creation',
      },
      effectId: 'human-fib-effect',
      effect: {
        type: 'fibking.word.select',
        payload: {
          roundId: 'human-fib-round',
          avoidWords: [],
          participantUserIds: ['human-fib-player'],
        },
      },
      includesAdultWords: false,
    });
    expect(selection.word).toBe('菡萏');
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM word_seen WHERE user_id = 'human-fib-player' AND pool = 'fibking'",
      ).first(),
    ).toEqual({ count: 1 });
  });

  it.each([
    payload,
    {
      schemaVersion: 1,
      game: 'decrypto',
      items: [
        {
          clientItemId: 'manual-decrypto-word',
          content: { word: '大象', category: 'testCategory', potentialIssues: [] },
        },
      ],
    } satisfies WordSubmissionInput,
    {
      schemaVersion: 1,
      game: 'undercover',
      items: [
        {
          clientItemId: 'manual-pair',
          content: {
            wordA: '牛奶',
            wordB: '豆浆',
            category: 'otherTestCategory',
            commonTraits: ['可以饮用', '早餐常见'],
            differences: ['主要原料不同', '来源不同'],
            potentialIssues: [],
          },
        },
      ],
    } satisfies WordSubmissionInput,
  ])(
    'publishes $game material only after separate, authenticated human approval and publication',
    async (input) => {
      const issued = await agent(100, 100, [input.game]);
      const batch = await submit(issued.token, input);
      const approval = action(batch, 'approve');
      const send = (token: string, isAdmin: boolean) =>
        SELF.fetch(`https://test.invalid/admin/word-submissions/batches/${batch.id}/actions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(isAdmin ? { 'X-Admin-Token': token } : { Authorization: `Bearer ${token}` }),
          },
          body: JSON.stringify(approval),
        });
      expect((await send(issued.token, false)).status).toBe(401);
      expect((await send(env.ADMIN_PASSWORD, true)).status).toBe(202);
      expect((await send(env.ADMIN_PASSWORD, true)).status).toBe(202);
      const approved = await readSubmissionBatch(env.DB, batch.id);
      expect(approved.items[0]).toMatchObject({
        status: 'passed',
        approvalReason: '',
        review: null,
        reviewModel: null,
        reviewVersion: null,
      });
      await applySubmissionAction(env, batch.id, action(approved, 'publish'));
      expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('published');
      const inventory =
        input.game === 'drawguess'
          ? 'drawguess_words'
          : input.game === 'decrypto'
            ? 'decrypto_words'
            : 'undercover_word_pairs';
      expect(
        await env.DB.prepare(
          `SELECT COUNT(*) AS count FROM ${inventory} WHERE status = 'active'`,
        ).first(),
      ).toEqual({ count: 1 });
      if (input.game === 'undercover') {
        const row = await env.DB.prepare('SELECT review_json FROM undercover_word_pairs').first<{
          review_json: string;
        }>();
        expect(JSON.parse(row?.review_json ?? '')).toEqual({
          actor: 'shared-admin',
          reason: '',
          modelReview: null,
        });
      }
      if (input.game === 'decrypto') {
        await env.DB.batch([
          env.DB.prepare("INSERT INTO users (id) VALUES ('human-decrypto-player')"),
          env.DB.prepare(`INSERT INTO rooms (id, code, game_type, host_user_id, creation_id,
            config_json, status, created_at, updated_at) VALUES ('human-decrypto-room', '9013',
            'decrypto', 'human-decrypto-player', 'human-decrypto-creation', '{}', 'active',
            '2026-11-26T00:00:00.000Z', '2026-11-26T00:00:00.000Z')`),
          ...[
            ['苹果', 'testCategoryD'],
            ['桥梁', 'testCategoryE'],
            ['火山', 'testCategoryF'],
            ['钢琴', 'testCategoryG'],
            ['月亮', 'space'],
            ['雨伞', 'testCategoryH'],
            ['沙漠', 'testCategoryF'],
          ].map(([word, category], index) =>
            env.DB.prepare(
              `INSERT INTO decrypto_words (id, word, category, status, created_at)
               VALUES (?, ?, ?, 'active', '2026-11-26T00:00:00.000Z')`,
            ).bind(`decrypto-fixture-${index}`, word, category),
          ),
        ]);
        const selectionInput = {
          db: env.DB,
          roomIdentity: {
            roomId: 'human-decrypto-room',
            roomCode: '9013',
            creationId: 'human-decrypto-creation',
          },
          effect: {
            type: 'decrypto.words.select' as const,
            payload: {
              requestId: 'human-decrypto-selection',
              gameSequence: 1,
              participantUserIds: ['human-decrypto-player'],
            },
          },
          includesAdultWords: false,
        };
        const selection = await getOrCreateDecryptoWordSelection(selectionInput);
        expect([...selection.blue, ...selection.purple]).toContain('大象');
        await applySubmissionAction(
          env,
          batch.id,
          action(await readSubmissionBatch(env.DB, batch.id), 'unpublish', '测试下架'),
        );
        expect(await getOrCreateDecryptoWordSelection(selectionInput)).toEqual(selection);
        await expect(
          getOrCreateDecryptoWordSelection({
            ...selectionInput,
            effect: {
              ...selectionInput.effect,
              payload: { ...selectionInput.effect.payload, gameSequence: 2 },
            },
          }),
        ).rejects.toThrow('Decrypto requires at least eight active keywords');
      }
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('approves at most the exact selected revisions atomically, within the full-batch write budget', async () => {
    const issued = await agent();
    const input: WordSubmissionInput = {
      ...payload,
      items: batchWords.map((word, index) => ({
        clientItemId: `manual-${index}`,
        content: { ...candidate, word },
      })),
    };
    const batch = await submit(issued.token, input);
    await applySubmissionAction(env, batch.id, {
      ...action(batch, 'dismiss', '不收录此条'),
      items: action(batch, 'dismiss').items.slice(0, 1),
    });
    await expect(applySubmissionAction(env, batch.id, action(batch, 'approve'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE',
    );
    const refreshed = await readSubmissionBatch(env.DB, batch.id);
    expect(refreshed.items.filter((item) => item.status === 'passed')).toHaveLength(0);
    const approval = action(
      { ...refreshed, items: refreshed.items.filter((item) => item.status === 'pending') },
      'approve',
    );
    const measured = createRowCountingDb(env.DB);
    await applySubmissionAction({ ...env, DB: measured.db }, batch.id, approval);
    expect(measured.counts.rowsWritten).toBeGreaterThan(0);
    expect(measured.counts.rowsWritten).toBeLessThan(1000);
    expect(measured.counts.rowsRead).toBeLessThan(2000);
    await applySubmissionAction(env, batch.id, approval);
    expect(
      (await readSubmissionBatch(env.DB, batch.id)).items.filter(
        (item) => item.approvalReason === '',
      ),
    ).toHaveLength(29);
  });

  it('dismisses items without a reason and records the empty reason', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    await applySubmissionAction(env, batch.id, action(batch, 'dismiss'));
    const dismissed = await readSubmissionBatch(env.DB, batch.id);
    expect(dismissed.items.every((item) => item.status === 'dismissed')).toBe(true);
    expect(
      await env.DB.prepare(
        "SELECT reason FROM word_submission_actions WHERE batch_id = ? AND action = 'dismiss'",
      )
        .bind(batch.id)
        .first<{ reason: string }>(),
    ).toEqual({ reason: '' });
  });

  it('preserves the model verdict through human override and rejects stale or unreviewed publication', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    await expect(applySubmissionAction(env, batch.id, action(batch, 'publish'))).rejects.toThrow();
    const id = crypto.randomUUID();
    modelReview(false);
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('complete');
    const rejected = await readSubmissionBatch(env.DB, batch.id);
    expect(rejected.items[0]?.review?.passed).toBe(false);
    await expect(
      applySubmissionAction(env, batch.id, action(rejected, 'publish')),
    ).rejects.toThrow();
    await env.DB.prepare(
      `UPDATE word_submission_items SET review_json = json_set(review_json, '$.canOverride', json('false')),
        review_version = 'historical-review' WHERE batch_id = ?`,
    )
      .bind(batch.id)
      .run();
    await applySubmissionAction(
      env,
      batch.id,
      action(rejected, 'approve', '已核对画法，人工放行。'),
    );
    const approved = await readSubmissionBatch(env.DB, batch.id);
    expect(approved.items[0]).toMatchObject({
      status: 'passed',
      review: { passed: false },
      reviewVersion: 'historical-review',
      approvalReason: '已核对画法，人工放行。',
    });
    await expect(applySubmissionAction(env, batch.id, action(rejected, 'publish'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE',
    );
    await applySubmissionAction(env, batch.id, action(approved, 'publish'));
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('published');
  });

  it('endorses pending items for review and refuses direct review of unendorsed items', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    await expect(
      applySubmissionAction(env, batch.id, action(batch, 'review', '', crypto.randomUUID())),
    ).rejects.toThrow('SUBMISSION_SELECTION_STALE_OR_NOT_ELIGIBLE');
    const endorsed = await endorse(batch);
    expect(endorsed.items[0]?.status).toBe('approved');
    expect(endorsed.items[0]?.approvalReason).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
    expect(await readSubmissionSettings(env.DB)).toMatchObject({ pending: 1, awaitingReview: 1 });
    await expect(applySubmissionAction(env, batch.id, action(endorsed, 'publish'))).rejects.toThrow(
      // Publish needs a completed review first: the publication context
      // rejects before the status gate is even evaluated.
      'SUBMISSION_HAS_NO_COMPLETED_REVIEW',
    );
    const events = await env.DB.prepare(
      'SELECT action, reason FROM word_submission_events WHERE item_id = ?',
    )
      .bind(batch.items[0]?.id)
      .all();
    expect(events.results).toContainEqual({ action: 'endorse', reason: '人工批准进入审核。' });
    await applySubmissionAction(env, batch.id, action(endorsed, 'dismiss', '不需要了'));
    expect(await readSubmissionSettings(env.DB)).toMatchObject({ pending: 0, awaitingReview: 0 });
  });

  it('withdraws an endorsement back to pending and closes the review gate again', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    await expect(applySubmissionAction(env, batch.id, action(batch, 'unendorse'))).rejects.toThrow(
      'SUBMISSION_SELECTION_STALE_OR_NOT_ELIGIBLE',
    );
    const endorsed = await endorse(batch);
    expect(endorsed.items[0]?.status).toBe('approved');
    await applySubmissionAction(env, batch.id, action(endorsed, 'unendorse'));
    const withdrawn = await readSubmissionBatch(env.DB, batch.id);
    expect(withdrawn.items[0]?.status).toBe('pending');
    expect(withdrawn.items[0]?.approvalReason).toBeNull();
    expect(await readSubmissionSettings(env.DB)).toMatchObject({ pending: 1, awaitingReview: 1 });
    await expect(
      applySubmissionAction(env, batch.id, action(withdrawn, 'review', '', crypto.randomUUID())),
    ).rejects.toThrow('SUBMISSION_SELECTION_STALE_OR_NOT_ELIGIBLE');
    const events = await env.DB.prepare(
      'SELECT action FROM word_submission_events WHERE item_id = ?',
    )
      .bind(batch.items[0]?.id)
      .all();
    expect(events.results).toContainEqual({ action: 'unendorse' });
  });

  it('deduplicates the same identity with different wording at validation and at storage', async () => {
    const issued = await agent();
    const first = await submit(issued.token, {
      ...payload,
      items: [{ clientItemId: 'one', content: { ...candidate, word: '长颈鹿' } }],
    });
    expect(first.items[0]?.status).toBe('pending');
    const second = await submit(issued.token, {
      ...payload,
      items: [
        {
          clientItemId: 'two',
          content: { ...candidate, word: '长颈鹿', potentialIssues: ['可能有歧义'] },
        },
      ],
    });
    expect(second.items[0]?.status).toBe('duplicate');
    expect(second.items[0]?.duplicateOf).toBe('previous-submission');
    const inBatch = await submit(issued.token, {
      ...payload,
      items: [
        { clientItemId: 'a', content: { ...candidate, word: '斑马' } },
        {
          clientItemId: 'b',
          content: { ...candidate, word: '斑马', potentialIssues: ['有歧义'] },
        },
      ],
    });
    expect(inBatch.items[0]?.status).toBe('pending');
    expect(inBatch.items[1]?.status).toBe('duplicate');
    expect(inBatch.items[1]?.duplicateOf).toBe('a');
  });

  it('persists infrastructure failure and never retries or publishes an uncertain model call', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    await applySubmissionAction(env, batch.id, action(batch, 'approve'));
    const approved = await readSubmissionBatch(env.DB, batch.id);
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await applySubmissionAction(env, batch.id, action(approved, 'review', '', id));
    await instance.waitForStatus('errored');
    const failed = await readSubmissionBatch(env.DB, batch.id);
    expect(failed.items[0]).toMatchObject({ status: 'failed', review: null, approvalReason: null });
    await expect(applySubmissionAction(env, batch.id, action(failed, 'publish'))).rejects.toThrow();
    expect(fetch).toHaveBeenCalledOnce();
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({ count: 1 });
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
  });

  it('fails fast on a model 5xx without retrying or sending later review groups', async () => {
    const issued = await agent();
    const batch = await submit(issued.token, {
      ...payload,
      items: batchWords.slice(0, 6).map((word, index) => ({
        clientItemId: `draw-${index}`,
        content: { ...candidate, word },
      })),
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 })),
    );
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('errored');
    const failed = await readSubmissionBatch(env.DB, batch.id);
    expect(failed.items).toHaveLength(6);
    expect(
      failed.items.every(
        (item) => item.status === 'failed' && item.failure === 'model-review:serviceUnavailable',
      ),
    ).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({
      count: 1,
    });
  });

  it('settles a failed initial load and permits a fresh explicit review without replaying the old job', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const endorsed = await endorse(batch);
    const id = crypto.randomUUID();
    const command = action(endorsed, 'review', '', id);
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await instance.modify(async (modifier) => {
      await modifier.disableSleeps();
      await modifier.mockStepError(
        { name: 'load-review' },
        new NonRetryableError('D1 load retries exhausted'),
      );
    });
    await applySubmissionAction(env, batch.id, command);
    await instance.waitForStatus('errored');
    const failed = await readSubmissionBatch(env.DB, batch.id);
    expect(failed.items[0]).toMatchObject({
      status: 'failed',
      failure: 'load-review:infrastructure_failure',
      // Revision starts at 0 and bumps once per applied write: endorse,
      // the review action, then the failure write.
      revision: 3,
    });
    const receipt = await env.DB.prepare(
      'SELECT status, completed_at FROM word_submission_actions WHERE id = ?',
    )
      .bind(id)
      .first<{ status: string; completed_at: string | null }>();
    expect(receipt?.status).toBe('failed');
    expect(receipt?.completed_at).toBeTypeOf('string');
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('failed');
    expect(await readSubmissionSettings(env.DB)).toMatchObject({ failed: 1 });
    expect(fetch).not.toHaveBeenCalled();
    expect(await applySubmissionAction(env, batch.id, command)).toEqual({ id, status: 'failed' });

    modelReview();
    const nextId = crypto.randomUUID();
    await using next = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, nextId);
    await applySubmissionAction(env, batch.id, {
      ...action(failed, 'review', '', nextId),
    });
    await next.waitForStatus('complete');
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('passed');
    expect(fetch).toHaveBeenCalledOnce();
    expect(await env.DB.prepare('SELECT COUNT(*) AS count FROM drawguess_words').first()).toEqual({
      count: 0,
    });
  });

  it('reconciles an errored instance whose failure checkpoint could not persist and never confirms it as running', async () => {
    const issued = await agent();
    const batch = await submit(issued.token);
    const id = crypto.randomUUID();
    await using instance = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, id);
    await instance.modify(async (modifier) => {
      await modifier.disableSleeps();
      await modifier.mockStepError(
        { name: 'load-review' },
        new NonRetryableError('D1 load retries exhausted'),
      );
      await modifier.mockStepError(
        { name: 'fail-review' },
        new NonRetryableError('D1 failure write retries exhausted'),
      );
    });
    const endorsed = await endorse(batch);
    await applySubmissionAction(env, batch.id, action(endorsed, 'review', '', id));
    await instance.waitForStatus('errored');
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('reviewing');
    const dispatch = () =>
      SELF.fetch(`https://test.invalid/admin/word-submissions/batches/${batch.id}/dispatch`, {
        method: 'POST',
        headers: { 'X-Admin-Token': env.ADMIN_PASSWORD, 'Content-Type': 'application/json' },
        body: JSON.stringify({ actionId: id }),
      });
    expect((await dispatch()).status).toBe(409);
    const recovered = await readSubmissionBatch(env.DB, batch.id);
    expect(recovered.items[0]).toMatchObject({
      status: 'failed',
      failure: 'dispatch:errored',
      // Revision starts at 0 and bumps once per applied write: endorse,
      // the review action, then the dispatch failure write.
      revision: 3,
    });
    expect((await dispatch()).status).toBe(409);
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.revision).toBe(3);
    expect(
      await env.DB.prepare(
        "SELECT COUNT(*) AS count FROM word_submission_events WHERE action_id = ? AND action = 'failed'",
      )
        .bind(id)
        .first(),
    ).toEqual({ count: 1 });
    expect(await readSubmissionSettings(env.DB)).toMatchObject({ failed: 1 });
    expect(fetch).not.toHaveBeenCalled();
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM editorial_model_requests').first(),
    ).toEqual({ count: 0 });

    modelReview();
    const nextId = crypto.randomUUID();
    await using next = await introspectWorkflowInstance(env.WORD_SUBMISSION_REVIEW, nextId);
    await applySubmissionAction(env, batch.id, action(recovered, 'review', '', nextId));
    await next.waitForStatus('complete');
    expect((await readSubmissionBatch(env.DB, batch.id)).items[0]?.status).toBe('passed');
    expect(fetch).toHaveBeenCalledOnce();
  });

  it.each([100, 10000])(
    'keeps indexed reads and insertion writes bounded with %i historical batches',
    async (size) => {
      const issued = await agent();
      await env.DB.prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
      INSERT INTO word_submission_batches (id, agent_id, game, idempotency_key, request_hash, created_at)
      SELECT printf('00000000-0000-4000-8000-%012d', i), ?, 'drawguess', 'history-' || i,
        'hash-' || i, '2020-01-01T00:00:00.000Z' FROM n`,
      )
        .bind(size, issued.agent.id)
        .run();
      // The admin library pages a game's batches through its (game, created_at) index and reaches
      // each batch's items by batch_id, never scanning either table.
      const listPlan = await env.DB.prepare(
        `EXPLAIN QUERY PLAN SELECT item.id FROM word_submission_batches batch
         CROSS JOIN word_submission_items item ON item.batch_id = batch.id
         JOIN word_submission_agents agent ON agent.id = batch.agent_id
         WHERE batch.game = ? ORDER BY batch.created_at, item.id LIMIT 31`,
      )
        .bind('drawguess')
        .all<{ detail: string }>();
      const listDetail = listPlan.results.map((row) => row.detail).join(' | ');
      expect(listDetail).toContain('idx_word_submission_batches_game_created');
      expect(listDetail).toContain('idx_word_submission_items_batch');
      expect(listDetail).not.toMatch(/SCAN (batch|item)\b/);
      await env.DB.prepare(
        `INSERT INTO word_submission_items
        (id, batch_id, game, client_item_id, identity, content_hash, title, category, material_json, status)
        SELECT '10000000-0000-4000-8000-' || printf('%012d', rowid),
          id, game, 'historical', 'identity-' || rowid, printf('%064x', rowid),
          '历史词语', 'testCategory', '{}', 'dismissed' FROM word_submission_batches`,
      ).run();
      const measured = createRowCountingDb(env.DB);
      const principal = await authenticateSubmissionToken(measured.db, `Bearer ${issued.token}`);
      expect(principal.agent.id).toBe(issued.agent.id);
      expect(measured.counts.rowsRead).toBeLessThan(30);
      measured.reset();
      // A live submission under the historical load, before the measured
      // validation and storage below.
      await submit(issued.token);
      measured.reset();
      const fresh = {
        ...payload,
        items: [{ clientItemId: 'fresh', content: { ...candidate, word: '北极熊' } }],
      };
      const validation = await validateSubmission(measured.db, fresh, principal);
      await storeSubmission(
        measured.db,
        fresh,
        principal,
        crypto.randomUUID(),
        'fresh-hash',
        validation.items,
      );
      expect(measured.counts.rowsWritten).toBeGreaterThan(0);
      expect(measured.counts.rowsWritten).toBeLessThan(150);
      expect(measured.counts.rowsRead).toBeLessThan(300);
      measured.reset();
      const maximum: WordSubmissionInput = {
        ...payload,
        items: batchWords.map((word, index) => ({
          clientItemId: `maximum-${index}`,
          content: { ...candidate, word },
        })),
      };
      const validationQueries = vi.spyOn(measured.db, 'prepare');
      const normalized = await validateSubmission(measured.db, maximum, principal);
      expect(validationQueries).toHaveBeenCalledTimes(4);
      validationQueries.mockRestore();
      expect(normalized.validation.items.filter((item) => item.status === 'invalid')).toEqual([]);
      const maximumBatch = await storeSubmission(
        measured.db,
        maximum,
        principal,
        crypto.randomUUID(),
        'maximum-hash',
        normalized.items,
      );
      expect(maximumBatch.items).toHaveLength(30);
      expect(maximumBatch.items.every((item) => item.status === 'pending')).toBe(true);
      expect(measured.counts.rowsWritten).toBeGreaterThan(0);
      expect(measured.counts.rowsWritten).toBeLessThan(1000);
      expect(measured.counts.rowsRead).toBeLessThan(2000);
      const reviewId = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO word_submission_actions
          (id, batch_id, action, request_hash, items_json, reason, status, created_at)
          VALUES (?, ?, 'review', 'budget-test', '[]', '', 'queued', ?)`,
        ).bind(reviewId, maximumBatch.id, new Date().toISOString()),
        env.DB.prepare(
          `UPDATE word_submission_items SET status = 'reviewing', review_id = ? WHERE batch_id = ?`,
        ).bind(reviewId, maximumBatch.id),
      ]);
      measured.reset();
      for (const item of maximumBatch.items) {
        await failSubmissionReviewItem(
          measured.db,
          reviewId,
          maximumBatch.id,
          item.id,
          'evidence:extractionFailed',
        );
      }
      expect(measured.counts.rowsRead).toBeLessThan(5000);
      expect(measured.counts.rowsWritten).toBeLessThan(3000);
      expect(
        await env.DB.prepare(
          "SELECT COUNT(*) AS count FROM word_submission_events WHERE action_id = ? AND action = 'failed'",
        )
          .bind(reviewId)
          .first(),
      ).toEqual({ count: 30 });
      const plan = await env.DB.prepare(
        `EXPLAIN QUERY PLAN SELECT id FROM word_submission_items
        WHERE game = ? AND content_hash = ? AND status <> 'duplicate' LIMIT 1`,
      )
        .bind('drawguess', 'a'.repeat(64))
        .all<{ detail: string }>();
      expect(
        plan.results.some((row) => row.detail.includes('idx_word_submission_items_content')),
      ).toBe(true);
    },
  );
});
