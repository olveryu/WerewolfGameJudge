import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, it } from 'vitest';

const APPLY_CALL = ['run', 'db:migrate:local'];
const JOURNAL_CALL = [
  'exec',
  'wrangler',
  'd1',
  'execute',
  'werewolf-db',
  '--local',
  '--config',
  'wrangler.toml',
  '--command',
  'SELECT name FROM d1_migrations',
  '--json',
];

it('allows migration output larger than the default subprocess buffer', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'd1-migration-output-'));
  try {
    const scripts = path.join(root, 'scripts');
    const lib = path.join(scripts, 'lib');
    const worker = path.join(root, 'packages/api-worker');
    const bin = path.join(root, 'bin');
    const marker = path.join(root, 'applied');
    mkdirSync(lib, { recursive: true });
    mkdirSync(path.join(worker, 'migrations'), { recursive: true });
    mkdirSync(bin);
    copyFileSync(
      path.resolve('scripts/setup-d1-migrations.mjs'),
      path.join(scripts, 'setup-d1-migrations.mjs'),
    );
    copyFileSync(path.resolve('scripts/lib/devConfig.mjs'), path.join(lib, 'devConfig.mjs'));
    writeFileSync(path.join(worker, 'migrations/001.sql'), '');
    writeFileSync(
      path.join(bin, 'pnpm'),
      // Answers only the two exact calls the setup makes; any other call fails.
      `#!/usr/bin/env node
const fs = require('node:fs');
const call = JSON.stringify(process.argv.slice(2));
if (call === ${JSON.stringify(JSON.stringify(APPLY_CALL))}) {
  process.stdout.write('x'.repeat(1_500_000), () => fs.writeFileSync(process.env.MIGRATION_MARKER, 'done'));
} else if (call === ${JSON.stringify(JSON.stringify(JOURNAL_CALL))}) {
  const results = fs.existsSync(process.env.MIGRATION_MARKER) ? [{ name: '001.sql' }] : [];
  process.stdout.write(JSON.stringify([{ results }]));
} else {
  process.stderr.write('pnpm stub: unexpected call ' + call + '\\n');
  process.exit(2);
}
`,
      { mode: 0o755 },
    );
    const output = execFileSync(process.execPath, [path.join(scripts, 'setup-d1-migrations.mjs')], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
        MIGRATION_MARKER: marker,
      },
      maxBuffer: 4 * 1024 * 1024,
    });
    expect(output).toContain('D1 migrations applied');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
