import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseEnv } from 'node:util';

import { beforeAll, expect, it } from 'vitest';
import { z } from 'zod';

const repositoryRoot = process.cwd();
const devEmail = 'dev@test.local';
// Each dev run starts several Node processes; a test runs the dev command at most twice.
const devRunTimeoutMs = 10_000;
const devTestTimeoutMs = 2 * devRunTimeoutMs;

function createFixture() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'game-judge-local-dev-')));
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(path.join(root, 'packages/api-worker'), { recursive: true });
  mkdirSync(path.join(root, 'bin'));
  return root;
}

function createDevFixture() {
  const root = createFixture();
  for (const script of ['setup-local-dev.mjs', 'dev.mjs']) {
    copyFileSync(path.join(repositoryRoot, 'scripts', script), path.join(root, 'scripts', script));
  }
  symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
  writeFileSync(
    path.join(root, 'bin/pnpm'),
    `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const call = args.join(' ');
// Answers only the exact commands of setup-local-dev.mjs and dev.mjs; any other call fails and names itself.
const command = /^run db:(migrate|seed):local$/.test(call)
  ? args[1]
  : /^--filter @game-judge\\/api-worker run dev --port \\d+ --ip 127\\.0\\.0\\.1 --inspector-port \\d+ --no-infer-origin-from-routes$/.test(call)
    ? 'worker'
    : /^--filter @game-judge\\/web run dev --port \\d+ --strictPort$/.test(call)
      ? 'web'
      : undefined;
if (command === undefined) {
  console.error('pnpm stub: unexpected call: ' + call);
  process.exit(2);
}
fs.appendFileSync(process.env.CALL_LOG, JSON.stringify({
  command, cwd: process.cwd(), args, apiUrl: process.env.VITE_CF_API_URL ?? '', pid: process.pid
}) + '\\n');
if (command === process.env.FAILING_SCRIPT) process.exit(7);
if (args[0] !== 'run') {
  // One server exits only after both have recorded their start; the runner then stops the other one.
  const exitingServer = process.env.FAILING_SERVER || 'worker';
  const exitCode = process.env.FAILING_SERVER ? 7 : 0;
  setInterval(() => {
    const calls = fs.readFileSync(process.env.CALL_LOG, 'utf8').trim().split('\\n').map(JSON.parse);
    if (command === exitingServer &&
        calls.some(call => call.command === 'worker') && calls.some(call => call.command === 'web')) {
      process.exit(exitCode);
    }
  }, 20);
}
`,
    { mode: 0o755 },
  );
  return root;
}

function runDevFixture(root: string, environment: Record<string, string> = {}) {
  const packageJson = z
    .object({ scripts: z.object({ dev: z.string() }) })
    .parse(JSON.parse(readFileSync(path.join(repositoryRoot, 'package.json'), 'utf8')));
  const logPath = path.join(root, 'calls.jsonl');
  writeFileSync(logPath, '');
  const result = spawnSync('sh', ['-c', packageJson.scripts.dev], {
    cwd: root,
    encoding: 'utf8',
    timeout: devRunTimeoutMs,
    env: {
      ...process.env,
      JWT_SECRET: undefined,
      FAILING_SCRIPT: '',
      FAILING_SERVER: '',
      PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
      CALL_LOG: logPath,
      ...environment,
    },
  });
  const calls = readFileSync(logPath, 'utf8')
    .trim()
    .split('\n')
    .map((line) =>
      z
        .strictObject({
          command: z.string(),
          cwd: z.string(),
          args: z.array(z.string()),
          apiUrl: z.string(),
          pid: z.number(),
        })
        .parse(JSON.parse(line)),
    );
  const report = [
    `dev exited with status ${result.status}, signal ${result.signal}${result.error ? `, error ${result.error.message}` : ''}`,
    `stdout:\n${result.stdout}`,
    `stderr:\n${result.stderr}`,
    `calls:\n${calls.map((call) => `${call.command} pid ${call.pid}`).join('\n')}`,
  ].join('\n');
  return { result, calls, report };
}

/** Asserts the dev command's exit status and shows its output when the status differs. */
function expectDevExit(run: ReturnType<typeof runDevFixture>, status: number) {
  expect(run.result.status, run.report).toBe(status);
}

it.each(['', 'db:migrate:local', 'db:seed:local'])(
  'runs migrations, seed and servers in order, stopping at failure "%s"',
  (failingScript) => {
    const root = createDevFixture();
    try {
      const run = runDevFixture(root, { FAILING_SCRIPT: failingScript });
      const { result, calls } = run;
      const expected = ['db:migrate:local', 'db:seed:local'];
      const failureIndex = expected.indexOf(failingScript);
      expect(calls.slice(0, 2).map((call) => call.command)).toEqual(
        failingScript ? expected.slice(0, failureIndex + 1) : expected,
      );
      expect(
        calls
          .slice(2)
          .map((call) => call.command)
          .sort(),
      ).toEqual(failingScript ? [] : ['web', 'worker']);
      for (const call of calls.filter((call) => call.command.startsWith('db:'))) {
        expect(call.cwd).toBe(path.join(root, 'packages/api-worker'));
      }
      expectDevExit(run, failingScript ? 1 : 0);
      if (failingScript) {
        expect(result.stderr).toContain(`failed at ${failingScript}; servers were not started`);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

async function occupyPortUnlessAlreadyInUse(port: number, host: string) {
  const server = createServer();
  return new Promise<ReturnType<typeof createServer> | undefined>((resolve, reject) => {
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') resolve(undefined);
      else reject(error);
    });
    server.listen(port, host, () => resolve(server));
  });
}

it(
  'skips occupied ports, matches the Vite API URL and reuses the generated auth key',
  async () => {
    const listeners = await Promise.all([
      occupyPortUnlessAlreadyInUse(8787, '127.0.0.1'),
      occupyPortUnlessAlreadyInUse(5173, '::1'),
      occupyPortUnlessAlreadyInUse(5174, '::1'),
      occupyPortUnlessAlreadyInUse(9229, '127.0.0.1'),
    ]);
    const root = createDevFixture();
    try {
      const run = runDevFixture(root);
      expectDevExit(run, 0);
      const { result, calls } = run;
      const worker = calls.find((call) => call.command === 'worker');
      const web = calls.find((call) => call.command === 'web');
      if (!worker || !web) throw new Error('Both development servers must have started');
      const workerPort = Number(worker.args[worker.args.indexOf('--port') + 1]);
      const webPort = Number(web.args[web.args.indexOf('--port') + 1]);
      const inspectorPort = Number(worker.args[worker.args.indexOf('--inspector-port') + 1]);
      expect(workerPort).toBeGreaterThan(0);
      expect(workerPort).not.toBe(8787);
      expect(webPort).toBeGreaterThan(5174);
      expect(inspectorPort).toBeGreaterThan(9229);
      expect(web.apiUrl).toBe(`http://127.0.0.1:${workerPort}`);
      expect(worker.args).toEqual([
        '--filter',
        '@game-judge/api-worker',
        'run',
        'dev',
        '--port',
        String(workerPort),
        '--ip',
        '127.0.0.1',
        '--inspector-port',
        String(inspectorPort),
        '--no-infer-origin-from-routes',
      ]);
      expect(web.args).toEqual([
        '--filter',
        '@game-judge/web',
        'run',
        'dev',
        '--port',
        String(webPort),
        '--strictPort',
      ]);
      const envPath = path.join(root, 'packages/api-worker/.env.local');
      const firstEnvironment = readFileSync(envPath, 'utf8');
      const key = parseEnv(firstEnvironment).JWT_SECRET;
      expect(key).toMatch(/^[a-f0-9]{64}$/);
      expect(result.stdout).not.toContain(key);
      expectDevExit(runDevFixture(root), 0);
      expect(readFileSync(envPath, 'utf8')).toBe(firstEnvironment);
    } finally {
      for (const server of listeners) {
        if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
      }
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

it.each(['.dev.vars', '.env', '.env.local', 'process'])(
  'preserves an existing auth key from %s without creating a replacement',
  (source) => {
    const root = createDevFixture();
    try {
      const content = '# Keep this configuration\nJWT_SECRET=existing-local-test-key\n';
      const filePath = path.join(root, 'packages/api-worker', source);
      if (source !== 'process') writeFileSync(filePath, content);
      const environment: Record<string, string> =
        source === 'process' ? { JWT_SECRET: 'existing-local-test-key' } : {};
      expectDevExit(runDevFixture(root, environment), 0);
      if (source !== 'process') expect(readFileSync(filePath, 'utf8')).toBe(content);
      if (source !== '.env.local') {
        expect(() => readFileSync(path.join(root, 'packages/api-worker/.env.local'))).toThrow();
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

it(
  'adds a missing key to .dev.vars without overwriting other settings or using an ignored process key',
  () => {
    const root = createDevFixture();
    try {
      const filePath = path.join(root, 'packages/api-worker/.dev.vars');
      const content = '# Preserved settings\nADMIN_PASSWORD=local-test-password\n';
      writeFileSync(filePath, content);
      expectDevExit(runDevFixture(root, { JWT_SECRET: 'ignored-process-key' }), 0);
      const updated = readFileSync(filePath, 'utf8');
      expect(updated.startsWith(content)).toBe(true);
      expect(parseEnv(updated).JWT_SECRET).toMatch(/^[a-f0-9]{64}$/);
      expectDevExit(runDevFixture(root), 0);
      expect(readFileSync(filePath, 'utf8')).toBe(updated);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

it(
  'rejects an explicitly empty auth key before either server starts',
  () => {
    const root = createDevFixture();
    try {
      const run = runDevFixture(root, { JWT_SECRET: '' });
      expectDevExit(run, 1);
      const { result, calls } = run;
      expect(result.stderr).toContain('Local JWT_SECRET is empty');
      expect(calls.map((call) => call.command)).toEqual(['db:migrate:local', 'db:seed:local']);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

it.each(['worker', 'web'])(
  'stops both servers when %s fails and returns failure',
  (failingServer) => {
    const root = createDevFixture();
    try {
      const run = runDevFixture(root, { FAILING_SERVER: failingServer });
      expectDevExit(run, 1);
      const { result, calls } = run;
      expect(result.stderr).toContain('Development servers stopped because a process failed');
      for (const call of calls.filter(
        (call) => call.command === 'worker' || call.command === 'web',
      )) {
        expect(() => process.kill(call.pid, 0)).toThrow(/ESRCH/);
      }
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
  devTestTimeoutMs,
);

let seedSql: string;

beforeAll(() => {
  const root = createFixture();
  try {
    for (const file of ['seed-local.mjs', 'seed-words.mjs']) {
      copyFileSync(path.join(repositoryRoot, 'scripts', file), path.join(root, 'scripts', file));
    }
    const catalogDir = path.join(root, 'packages/game-engine/src/product/rewards');
    mkdirSync(catalogDir, { recursive: true });
    copyFileSync(
      path.join(repositoryRoot, 'packages/game-engine/src/product/rewards/catalog.ts'),
      path.join(catalogDir, 'catalog.ts'),
    );
    symlinkSync(path.join(repositoryRoot, 'node_modules'), path.join(root, 'node_modules'), 'dir');
    const capture = path.join(root, 'seed.sql');
    const invocation = path.join(root, 'invocation.json');
    writeFileSync(
      path.join(root, 'bin/pnpm'),
      `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
// Answers only the exact seed command of seed-local.mjs; any other call fails and names itself.
const prefix = 'exec wrangler d1 execute werewolf-db --local --config=wrangler.toml --file=';
const call = args.join(' ');
if (args.length !== 8 || !call.startsWith(prefix)) {
  console.error('pnpm stub: unexpected call: ' + call);
  process.exit(2);
}
const sqlPath = args[7].slice('--file='.length);
fs.copyFileSync(sqlPath, process.env.SQL_CAPTURE);
fs.writeFileSync(process.env.INVOCATION_CAPTURE, JSON.stringify({ args, sqlPath, cwd: process.cwd() }));
`,
      { mode: 0o755 },
    );
    execFileSync(process.execPath, [path.join(root, 'scripts/seed-local.mjs')], {
      stdio: 'pipe',
      env: {
        ...process.env,
        PATH: `${path.join(root, 'bin')}${path.delimiter}${process.env.PATH ?? ''}`,
        SQL_CAPTURE: capture,
        INVOCATION_CAPTURE: invocation,
      },
    });
    seedSql = readFileSync(capture, 'utf8');
    const call = z
      .strictObject({ args: z.array(z.string()), sqlPath: z.string(), cwd: z.string() })
      .parse(JSON.parse(readFileSync(invocation, 'utf8')));
    expect(call.cwd).toBe(path.join(root, 'packages/api-worker'));
    expect(call.args.slice(0, -1)).toEqual([
      'exec',
      'wrangler',
      'd1',
      'execute',
      'werewolf-db',
      '--local',
      '--config=wrangler.toml',
    ]);
    expect(() => readFileSync(call.sqlPath)).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

function withMigratedDatabase(run: (database: DatabaseSync) => void) {
  const database = new DatabaseSync(':memory:');
  try {
    const migrationDir = path.join(repositoryRoot, 'packages/api-worker/migrations');
    for (const file of readdirSync(migrationDir)
      .filter((name) => name.endsWith('.sql'))
      .sort()) {
      database.exec(readFileSync(path.join(migrationDir, file), 'utf8'));
    }
    database.exec('PRAGMA foreign_keys = ON');
    run(database);
  } finally {
    database.close();
  }
}

it('seeds preview word pools without creating local accounts or rewards', () => {
  const sql = execFileSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { wordSeedSql } from './scripts/seed-words.mjs'; process.stdout.write(wordSeedSql)",
    ],
    { encoding: 'utf8' },
  );
  withMigratedDatabase((database) => {
    database.exec(sql);
    for (const table of ['users', 'user_stats']) {
      expect(database.prepare(`SELECT * FROM ${table}`).all()).toEqual([]);
    }
    const missing = database
      .prepare(
        `
      SELECT game FROM word_games WHERE NOT EXISTS (
        SELECT 1 FROM word_draw_index
        WHERE pool = game AND is_adult = 0 AND members <> ','
      )
    `,
      )
      .all();
    expect(missing, 'Add playable general words to scripts/seed-words.mjs').toEqual([]);
  });
});

it('appends missing catalog rewards only to the development account and bumps its version once', () => {
  withMigratedDatabase((database) => {
    database.exec(seedSql);
    const catalog = database.prepare('SELECT unlocked_items FROM user_stats').get()?.unlocked_items;
    if (typeof catalog !== 'string') throw new Error('Missing development reward catalog');
    database.exec(`
      UPDATE user_stats SET unlocked_items = json_array('custom', json_extract(unlocked_items, '$[0]')),
        version = 7, normal_packs = 1, xp = 42;
      INSERT INTO users (id, is_anonymous) VALUES ('guest', 1);
      INSERT INTO user_stats (user_id) VALUES ('guest');
      DELETE FROM decrypto_words WHERE id = 'decrypto-local-024';
    `);
    database.exec(seedSql);
    database.exec(seedSql);
    expect(
      database
        .prepare(
          "SELECT unlocked_items, version, xp, normal_packs FROM user_stats WHERE user_id != 'guest'",
        )
        .get(),
    ).toEqual({
      unlocked_items: `["custom",${catalog.slice(1)}`,
      version: 8,
      xp: 42,
      normal_packs: 1,
    });
    expect(
      database
        .prepare("SELECT unlocked_items, version FROM user_stats WHERE user_id = 'guest'")
        .get(),
    ).toEqual({ unlocked_items: '[]', version: 0 });
    expect(
      database.prepare("SELECT status FROM decrypto_words WHERE id = 'decrypto-local-024'").get(),
    ).toEqual({ status: 'active' });
  });
});

it('seeds an empty migrated database and preserves changed accounts, progress and words on rerun', () => {
  withMigratedDatabase((database) => {
    database.exec(seedSql);
    expect(database.prepare('SELECT email FROM users').all()).toEqual([{ email: devEmail }]);
    expect(database.prepare('SELECT level, normal_packs FROM user_stats').get()).toEqual({
      level: 99,
      normal_packs: 10,
    });
    database.exec(`
      UPDATE users SET display_name = 'Keep me', password_hash = 'changed', updated_at = 'preserved';
      UPDATE user_stats SET xp = 42, level = 2, games_played = 3,
        normal_packs = 1, golden_packs = 0, version = 7,
        last_login_reward_at = '2026-11-25T12:00:00.000Z';
      UPDATE fib_words SET usage_note = 'Edited locally';
      UPDATE undercover_word_pairs SET status = 'disabled';
      UPDATE drawguess_words SET status = 'disabled', disabled_at = 'preserved';
      UPDATE decrypto_words SET status = 'disabled';
      CREATE TABLE seed_child (user_id TEXT REFERENCES users(id) ON DELETE CASCADE);
      INSERT INTO seed_child SELECT id FROM users;
    `);
    const tables = [
      'users',
      'user_stats',
      'fib_word_sequence',
      'fib_words',
      'undercover_word_pairs',
      'drawguess_words',
      'drawbluff_words',
      'decrypto_words',
      'seed_child',
    ];
    const before = tables.map((table) => database.prepare(`SELECT * FROM ${table}`).all());
    database.exec(seedSql);
    expect(tables.map((table) => database.prepare(`SELECT * FROM ${table}`).all())).toEqual(before);
  });
});

it('preserves an existing Undercover pair when its seeded pair conflicts under another ID', () => {
  withMigratedDatabase((database) => {
    database.exec(`
      INSERT INTO undercover_word_pairs
        (id, word_a, word_b, category, status, created_at, reviewed_at, review_json)
      VALUES
        ('custom-apple-pair', '苹果', '香蕉', 'food', 'disabled', 'preserved', 'preserved', '{}');
    `);

    expect(() => database.exec(seedSql)).not.toThrow();
    expect(
      database
        .prepare(
          "SELECT id, category, status, created_at FROM undercover_word_pairs WHERE word_a = '苹果' AND word_b = '香蕉'",
        )
        .all(),
    ).toEqual([
      {
        id: 'custom-apple-pair',
        category: 'food',
        status: 'disabled',
        created_at: 'preserved',
      },
    ]);
  });
});

it('preserves an existing DrawGuess word when its seeded word conflicts under another ID', () => {
  withMigratedDatabase((database) => {
    database.exec(`
      INSERT INTO drawguess_words
        (id, word, category, difficulty, status, created_at, disabled_at)
      VALUES
        ('custom-panda-word', '大熊猫', 'food', 'easy', 'disabled', 'preserved', 'preserved');
    `);

    expect(() => database.exec(seedSql)).not.toThrow();
    expect(
      database
        .prepare(
          "SELECT id, category, status, created_at, disabled_at FROM drawguess_words WHERE word = '大熊猫'",
        )
        .all(),
    ).toEqual([
      {
        id: 'custom-panda-word',
        category: 'food',
        status: 'disabled',
        created_at: 'preserved',
        disabled_at: 'preserved',
      },
    ]);
  });
});

it('recovers an interrupted seed without resetting rows already written', () => {
  withMigratedDatabase((database) => {
    database.exec(seedSql.split(';').slice(0, 3).join(';') + ';');
    database.exec("UPDATE user_stats SET xp = 123; UPDATE users SET display_name = 'Preserved'");
    database.exec(seedSql);
    expect(database.prepare('SELECT xp FROM user_stats').get()).toEqual({ xp: 123 });
    expect(database.prepare('SELECT display_name FROM users').get()).toEqual({
      display_name: 'Preserved',
    });
    for (const [table, count] of [
      ['fib_word_sequence', 10],
      ['fib_words', 10],
      ['undercover_word_pairs', 12],
      ['drawguess_words', 60],
      ['drawbluff_words', 60],
      ['decrypto_words', 56],
    ]) {
      expect(database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()).toEqual({ count });
    }
  });
});

it('provides eight selectable local Decrypto keywords without replacing an existing word identity', () => {
  withMigratedDatabase((database) => {
    database.exec(
      "INSERT INTO decrypto_words (id, word, category, status, created_at) VALUES ('keep-apple', '苹果', 'ingredients', 'disabled', 'preserved')",
    );
    database.exec(seedSql);
    expect(
      database
        .prepare("SELECT id, status, created_at FROM decrypto_words WHERE word = '苹果'")
        .get(),
    ).toEqual({ id: 'keep-apple', status: 'disabled', created_at: 'preserved' });
    const localActive = database
      .prepare(
        "SELECT COUNT(*) AS count FROM decrypto_words WHERE id LIKE 'decrypto-local-%' AND status = 'active'",
      )
      .get();
    expect(Number(localActive?.count)).toBeGreaterThanOrEqual(8);
    // The shared draw reads the decrypto audience rows, which the triggers keep equal to the
    // active words' draw ordinals; the seeded categories are all general.
    const activeOrdinals = database
      .prepare(
        "SELECT draw_ordinal FROM decrypto_words WHERE status = 'active' ORDER BY draw_ordinal",
      )
      .all()
      .map((row) => Number(row.draw_ordinal));
    const rows = database
      .prepare(
        "SELECT is_adult, members FROM word_draw_index WHERE pool = 'decrypto' ORDER BY is_adult",
      )
      .all();
    expect(rows.map((row) => Number(row.is_adult))).toEqual([0, 1]);
    const members = String(rows[0]?.members)
      .split(',')
      .filter((token) => token.length > 0)
      .map(Number)
      .sort((left, right) => left - right);
    expect(members).toEqual(activeOrdinals);
    expect(rows[1]?.members).toBe(',');
  });
});

it('uses an existing development account UUID when restoring missing stats', () => {
  withMigratedDatabase((database) => {
    database.exec(seedSql.split(';')[0] + ';');
    database.exec("UPDATE users SET id = 'existing-dev-id', password_hash = 'preserved'");
    database.exec(seedSql);
    expect(database.prepare('SELECT id, password_hash FROM users').get()).toEqual({
      id: 'existing-dev-id',
      password_hash: 'preserved',
    });
    expect(database.prepare('SELECT user_id FROM user_stats').get()).toEqual({
      user_id: 'existing-dev-id',
    });
  });
});

it('fails explicitly rather than replacing an unrelated account using the reserved UUID', () => {
  withMigratedDatabase((database) => {
    database.exec(seedSql.split(';')[0] + ';');
    database.exec("UPDATE users SET email = 'other@test.local'");
    expect(() => database.exec(seedSql)).toThrow(/UNIQUE constraint failed: users.id/);
    expect(database.prepare('SELECT email FROM users').get()).toEqual({
      email: 'other@test.local',
    });
    expect(database.prepare('SELECT * FROM user_stats').all()).toEqual([]);
  });
});
