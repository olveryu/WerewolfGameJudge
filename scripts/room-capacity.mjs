/** Local-only SQLite DO comparison. Run from the repository root with Node 22.22.1. */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';

import { summarizeCapacity } from './lib/roomCapacitySummary.mjs';

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(require.resolve('wrangler'))(
  'miniflare',
);
const baseline = (path) =>
  execFileSync('git', ['show', `659ecaf8e6a01489a97a289475f98a1b4a14a7dc:${path}`], {
    encoding: 'utf8',
  });
const schema = 'packages/api-worker/src/platform/commands/storageSchema.ts';
const base = baseline(schema);
const current = readFileSync(schema, 'utf8');
const { build } = createRequire(require.resolve('wrangler'))('esbuild');
const workloads = await build({
  entryPoints: ['scripts/lib/roomCapacityWorkload.mjs'],
  bundle: true,
  write: false,
  platform: 'node',
  banner: {
    js: "import {createRequire} from 'node:module'; const require=createRequire('/workloads.js');",
  },
  mainFields: ['module', 'main'],
  conditions: ['workerd', 'worker', 'browser'],
  format: 'esm',
  external: ['cloudflare:*', 'node:*'],
  plugins: [
    {
      name: 'baseline-room',
      setup(builder) {
        builder.onResolve({ filter: /^baseline-(pipeline|gateway)$/ }, ({ path }) => ({
          path:
            path === 'baseline-pipeline'
              ? 'packages/api-worker/src/platform/commands/CommandPipeline.ts'
              : 'packages/api-worker/src/platform/realtime/RoomGateway.ts',
          namespace: 'base',
        }));
        builder.onLoad({ filter: /.*/, namespace: 'base' }, ({ path }) => ({
          contents: baseline(path),
          loader: 'ts',
          resolveDir: dirname(resolve(path)),
        }));
      },
    },
  ],
});

// Keep both initializers in the same isolate to exercise rollback without exporting room data.
const worker = `
import { DurableObject } from 'cloudflare:workers';
import { initializeRoomStorage as old } from './old.js';
import { initializeRoomStorage as updated } from './updated.js';
import { play, idle } from './workloads.js';
export class Sample extends DurableObject {
  webSocketClose(socket) { socket.close(); }
  alarm() { throw Error('Unexpected real-time alarm during controlled delivery'); }
  async fetch(request) {
    const [layout, count, size] = await request.json();
    const storage = this.ctx.storage;
    if (size === 'idle') return Response.json(await idle(this.ctx,layout,count));
    const sql = storage.sql;
    const [create, reopen] = layout === 'old' ? [old, updated] : [updated, old];
    if (await create(storage) !== 'created') throw Error('Sample reused');
    const before = sql.databaseSize;
    if (typeof size === 'string') {
      const cost = await play(storage, layout, count, size);
      if (await reopen(storage) !== 'current') throw Error('Incompatible room');
      return Response.json({layout,count,game:size,bytes:sql.databaseSize-before,...cost});
    }
    const totals = {};
    function run(operation, query, ...params) {
      const cursor = sql.exec(query, ...params);
      const rows = cursor.toArray();
      const cost = totals[operation] ??= { read: 0, written: 0 };
      cost.read += cursor.rowsRead;
      cost.written += cursor.rowsWritten;
      return rows;
    }
    const payload = JSON.stringify({data:'x'.repeat(size)});
    storage.transactionSync(() => {
      for (let i=0; i<count; i++) {
        const id = String(i);
        const clean = () => run('expiry', 'DELETE FROM command_receipts WHERE expires_at <= 0 AND NOT EXISTS (SELECT 1 FROM effect_outbox WHERE origin_command_id = command_id)');
        clean();
        run('receipt', "INSERT INTO command_receipts VALUES (?, 'werewolf', 'user', 'actor', NULL, 'test', '{}', 'seed', 'committed', 1, ?, 0, 1)", id, payload);
        run('enqueue', "INSERT INTO effect_outbox VALUES (?, ?, 'game', 'werewolf', 'test', ?, '{}', 'pending', 0, 0, 1, 0, NULL)", id, id, id);
        if (layout === 'old') clean();
      }
    });
    const bytes = sql.databaseSize - before;
    if (await reopen(storage) !== 'current') throw Error('Incompatible layout');
    const due = run('due', "SELECT id FROM effect_outbox WHERE status='pending' AND available_at <= 0 ORDER BY available_at, created_at, id LIMIT 1");
    if (count) {
      if (run('read', "SELECT result_json FROM command_receipts WHERE command_id='0'")[0].result_json !== payload || due[0].id !== '0') throw Error('Lost row');
      run('claim', "UPDATE effect_outbox SET attempt_count=1, available_at=120000 WHERE id='0' RETURNING id");
      run('complete', "DELETE FROM effect_outbox WHERE id='0' RETURNING id");
    }
    return Response.json({layout, count, size, bytes, totals});
  }
}
export default {fetch(request, env) { return env.SAMPLE.get(env.SAMPLE.newUniqueId()).fetch(request); }};
`;

const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: '127.0.0.1',
    port: 0,
    cf: false,
    compatibilityFlags: ['nodejs_compat'],
    compatibilityDate: '2026-10-01',
    modules: [
      { type: 'ESModule', path: 'sample.js', contents: worker },
      { type: 'ESModule', path: 'workloads.js', contents: workloads.outputFiles[0].text },
      { type: 'ESModule', path: 'old.js', contents: stripTypeScriptTypes(base) },
      { type: 'ESModule', path: 'updated.js', contents: stripTypeScriptTypes(current) },
    ],
    durableObjects: { SAMPLE: { className: 'Sample', useSQLite: true } },
  }),
);
try {
  await mf.ready;
  for (const count of [1, 8, 12, 20]) {
    for (const layout of ['old', 'updated']) {
      const response = await mf.dispatchFetch('http://localhost/', {
        method: 'POST',
        body: JSON.stringify([layout, count, 'idle']),
      });
      if (!response.ok) throw new Error(await response.text());
      console.log(JSON.stringify({ workload: 'idle', trials: 1, ...(await response.json()) }));
    }
  }
  for (const [count, size] of [
    [0, 64],
    [16, 64],
    [1000, 64],
    [1000, 5800],
    [12, 'werewolf'],
    [20, 'spotmatch'],
  ]) {
    const samples = { old: [], updated: [] };
    const trials = 20;
    for (let round = 0; round <= trials; round++) {
      for (const layout of round % 2 ? ['old', 'updated'] : ['updated', 'old']) {
        const start = performance.now();
        const response = await mf.dispatchFetch('http://localhost/', {
          method: 'POST',
          body: JSON.stringify([layout, count, size]),
        });
        if (!response.ok) throw new Error(await response.text());
        const {
          layout: measured,
          count: players,
          game,
          size: bytes,
          ...metrics
        } = await response.json();
        const latencyMs = performance.now() - start;
        if (measured !== layout || players !== count || (game ?? bytes) !== size)
          throw new Error('Unexpected capacity workload');
        if (round === 0) continue;
        samples[layout].push({ ...metrics, latencyMs });
      }
    }
    for (const [layout, observations] of Object.entries(samples)) {
      if (observations.length !== trials) throw new Error('Incomplete capacity pairs');
      const workload = typeof size === 'string' ? { game: size } : { size };
      console.log(
        JSON.stringify({
          layout,
          count,
          ...workload,
          trials,
          metrics: summarizeCapacity(observations),
        }),
      );
    }
  }
} finally {
  await mf.dispose();
}
