/** Supply writes submissions: system agent, pending items, duplicate marking. */
import { env } from 'cloudflare:test';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  deleteSubmissionAgent,
  listSubmissionAgents,
  rotateSubmissionCredential,
  setSubmissionAgentStatus,
  SUPPLY_AGENT_ID,
  SUPPLY_AGENT_NAME,
  updateSubmissionAgent,
} from '../credentials';
import { storeSupplySubmissions } from '../ingestion';

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM word_submission_events'),
    env.DB.prepare('DELETE FROM word_submission_actions'),
    env.DB.prepare('DELETE FROM word_submission_control_events'),
    // The system agent points at its credential: clear the reference before
    // deleting credentials, or the FK blocks the cleanup.
    env.DB.prepare('UPDATE word_submission_agents SET current_credential_id = NULL'),
    env.DB.prepare('DELETE FROM word_submission_credentials'),
    env.DB.prepare('DELETE FROM word_submission_items'),
    env.DB.prepare('DELETE FROM word_submission_batches'),
    // Daily usage rows reference agents; delete them before the agents.
    env.DB.prepare('DELETE FROM word_submission_daily_usage'),
    env.DB.prepare('DELETE FROM word_submission_agents'),
    env.DB.prepare(
      `UPDATE word_submission_limits SET accepting = 1, pending_count = 0,
       awaiting_review_count = 0, awaiting_publication_count = 0, failed_count = 0,
       published_count = 0, submission_day = '', submitted_today = 0 WHERE id = 1`,
    ),
  ]);
});

const fibWord = {
  word: '菡萏',
  definition: {
    coreMeaning: '荷花的别称，古人常在诗文中用来称呼荷花。',
    usageNote: '多见于古典诗文和书面描写，不是现代口语中的常用称呼。',
  },
  category: 'testCategory',
  references: [{ url: 'https://example.test/source', note: '菡萏：荷花的别称。' }],
};

describe('storeSupplySubmissions', () => {
  it('ensures the system agent row and stores generated words as pending submissions', async () => {
    const runId = crypto.randomUUID();
    const batch = await storeSupplySubmissions(env.DB, 'fibking', runId, [
      { clientItemId: 'pack-1:0', content: fibWord },
    ]);
    // One batch per supply run, id = run id.
    expect(batch.id).toBe(runId);
    expect(batch.game).toBe('fibking');
    expect(batch.agentName).toBe(SUPPLY_AGENT_NAME);
    expect(batch.items).toHaveLength(1);
    expect(batch.items[0]).toMatchObject({
      title: '菡萏',
      category: 'testCategory',
      status: 'pending',
      duplicateOf: null,
    });

    const agent = await env.DB.prepare(
      `SELECT id, name, status, daily_quota, pending_quota, games_json
       FROM word_submission_agents WHERE id = ?`,
    )
      .bind(SUPPLY_AGENT_ID)
      .first<{
        id: string;
        name: string;
        status: string;
        daily_quota: number;
        pending_quota: number;
        games_json: string;
      }>();
    expect(agent).toMatchObject({
      id: SUPPLY_AGENT_ID,
      name: SUPPLY_AGENT_NAME,
      status: 'active',
      daily_quota: 1000,
      pending_quota: 1000,
    });
    expect(JSON.parse(agent?.games_json ?? '[]')).toEqual([
      'fibking',
      'undercover',
      'drawguess',
      'decrypto',
      'drawbluff',
    ]);
    const credential = await env.DB.prepare(
      `SELECT prefix, revoked_at, expires_at FROM word_submission_credentials
       WHERE agent_id = ?`,
    )
      .bind(SUPPLY_AGENT_ID)
      .first<{ prefix: string; revoked_at: string | null; expires_at: string }>();
    expect(credential?.prefix).toBe('supply');
    expect(credential?.revoked_at).toBeNull();

    // A second run ensures the same agent row instead of duplicating it.
    await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      {
        clientItemId: 'pack-2:0',
        content: { ...fibWord, word: '芙蕖' },
      },
    ]);
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM word_submission_agents WHERE id = ?')
        .bind(SUPPLY_AGENT_ID)
        .first(),
    ).toEqual({ count: 1 });
  });

  it('updates an existing system agent before accepting a newly added game', async () => {
    await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      { clientItemId: 'old-item', content: fibWord },
    ]);
    await env.DB.prepare('UPDATE word_submission_agents SET games_json = ? WHERE id = ?')
      .bind('["fibking","undercover","drawguess","decrypto"]', SUPPLY_AGENT_ID)
      .run();

    const batch = await storeSupplySubmissions(env.DB, 'drawbluff', crypto.randomUUID(), [
      {
        clientItemId: 'new-item',
        content: { word: '大熊猫', category: 'animals', potentialIssues: [] },
      },
    ]);
    expect(batch.items[0]).toMatchObject({ title: '大熊猫', status: 'pending' });
  });

  it('marks a regenerated duplicate as duplicate, not pending', async () => {
    await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      { clientItemId: 'pack-1:0', content: fibWord },
    ]);
    const second = await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      { clientItemId: 'pack-2:0', content: fibWord },
    ]);
    expect(second.items).toHaveLength(1);
    expect(second.items[0]).toMatchObject({ title: '菡萏', status: 'duplicate' });
    expect(second.items[0]?.duplicateOf).not.toBeNull();
    expect(
      (
        await env.DB.prepare(
          'SELECT status, COUNT(*) AS count FROM word_submission_items GROUP BY status ORDER BY status',
        ).all()
      ).results,
    ).toEqual([
      { status: 'duplicate', count: 1 },
      { status: 'pending', count: 1 },
    ]);
  });

  it('stores supply outside external intake pauses and daily quotas', async () => {
    await env.DB.prepare(
      `UPDATE word_submission_limits SET accepting = 0, submission_day = ?, submitted_today = 1000
       WHERE id = 1`,
    )
      .bind(new Date().toISOString().slice(0, 10))
      .run();

    const batch = await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      { clientItemId: 'pack-1:0', content: fibWord },
    ]);

    expect(batch.items[0]?.status).toBe('pending');
    expect(
      await env.DB.prepare(
        'SELECT pending_count, submitted_today FROM word_submission_limits WHERE id = 1',
      ).first(),
    ).toEqual({ pending_count: 1, submitted_today: 1000 });
    expect(
      await env.DB.prepare('SELECT pending_count FROM word_submission_agents WHERE id = ?')
        .bind(SUPPLY_AGENT_ID)
        .first(),
    ).toEqual({ pending_count: 0 });
    expect(
      await env.DB.prepare(
        'SELECT COUNT(*) AS count FROM word_submission_daily_usage WHERE agent_id = ?',
      )
        .bind(SUPPLY_AGENT_ID)
        .first(),
    ).toEqual({ count: 0 });
  });

  it('keeps the internal supply principal out of the Agent registry and immutable', async () => {
    await storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
      { clientItemId: 'pack-1:0', content: fibWord },
    ]);

    expect(await listSubmissionAgents(env.DB)).toEqual([]);
    await expect(
      setSubmissionAgentStatus(env.DB, SUPPLY_AGENT_ID, 'revoked'),
    ).rejects.toMatchObject({
      status: 409,
    });
    await expect(rotateSubmissionCredential(env.DB, SUPPLY_AGENT_ID, 30)).rejects.toMatchObject({
      status: 409,
    });
    await expect(deleteSubmissionAgent(env.DB, SUPPLY_AGENT_ID)).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      updateSubmissionAgent(env.DB, SUPPLY_AGENT_ID, {
        name: SUPPLY_AGENT_NAME,
        description: '',
        games: ['fibking'],
        dailyQuota: 1000,
        pendingQuota: 1000,
      }),
    ).rejects.toMatchObject({ status: 409 });

    expect(
      await env.DB.prepare('SELECT status FROM word_submission_agents WHERE id = ?')
        .bind(SUPPLY_AGENT_ID)
        .first(),
    ).toEqual({ status: 'active' });
  });

  it('stores an undercover pair as a pending submission with its pair identity', async () => {
    const batch = await storeSupplySubmissions(env.DB, 'undercover', crypto.randomUUID(), [
      {
        clientItemId: 'pack-1:0',
        content: {
          wordA: '熬夜',
          wordB: '赖床',
          category: 'otherTestCategory',
          commonTraits: ['作息习惯', '感觉困倦'],
          differences: ['发生时间', '是否入睡'],
          potentialIssues: [],
        },
      },
    ]);
    expect(batch.items).toHaveLength(1);
    expect(batch.items[0]).toMatchObject({ title: '熬夜 / 赖床', status: 'pending' });
  });

  it('fails loudly on an invalid generated item instead of dropping it', async () => {
    await expect(
      storeSupplySubmissions(env.DB, 'fibking', crypto.randomUUID(), [
        // No definition: the submission schema rejects it.
        { clientItemId: 'pack-1:0', content: { word: '菡萏', category: 'testCategory' } },
      ]),
    ).rejects.toThrow('Supply submission failed validation');
    expect(
      await env.DB.prepare('SELECT COUNT(*) AS count FROM word_submission_items').first(),
    ).toEqual({ count: 0 });
  });
});
