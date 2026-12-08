/** Locks API Worker CI deployment to the package-owned Wrangler configuration. */

import fs from 'node:fs';
import path from 'node:path';

import { parse } from 'yaml';
import { z } from 'zod';

interface WorkerDeployScripts {
  readonly deploy: string;
  readonly migrateRemote: string;
}

function readWorkerScripts(): WorkerDeployScripts {
  const packageJson: unknown = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'packages', 'api-worker', 'package.json'), 'utf-8'),
  );
  if (typeof packageJson !== 'object' || packageJson === null || Array.isArray(packageJson)) {
    throw new Error('api-worker package.json must contain an object');
  }
  if (
    !('scripts' in packageJson) ||
    typeof packageJson.scripts !== 'object' ||
    packageJson.scripts === null ||
    Array.isArray(packageJson.scripts)
  ) {
    throw new Error('api-worker package.json must define scripts');
  }
  const scripts = packageJson.scripts;
  if (!('deploy' in scripts) || typeof scripts.deploy !== 'string') {
    throw new Error('api-worker package.json must define a deploy script');
  }
  if (!('db:migrate:remote' in scripts) || typeof scripts['db:migrate:remote'] !== 'string') {
    throw new Error('api-worker package.json must define a db:migrate:remote script');
  }
  return { deploy: scripts.deploy, migrateRemote: scripts['db:migrate:remote'] };
}

describe('API Worker deployment config ownership', () => {
  it('binds remote migration and deploy scripts to the Worker config', () => {
    const scripts = readWorkerScripts();

    expect(scripts.migrateRemote).toContain('--config wrangler.toml');
    expect(scripts.deploy).toContain('--config wrangler.toml');
  });

  it('runs the package scripts with official Wrangler authentication variables', () => {
    const workflow: unknown = parse(
      fs.readFileSync(path.join(process.cwd(), '.github', 'workflows', 'ci.yml'), 'utf-8'),
    );
    const workerJob = z
      .object({
        jobs: z.object({
          'deploy-api-worker': z.object({
            env: z.record(z.string(), z.string()),
            steps: z.array(z.object({ run: z.string().optional(), uses: z.string().optional() })),
          }),
        }),
      })
      .parse(workflow).jobs['deploy-api-worker'];
    const runs = workerJob.steps.map((step) => step.run);

    expect(workerJob.env).toEqual({
      CLOUDFLARE_API_TOKEN: '${{ secrets.CLOUDFLARE_API_TOKEN }}',
      CLOUDFLARE_ACCOUNT_ID: '${{ secrets.CLOUDFLARE_ACCOUNT_ID }}',
    });
    expect(runs).toContain('pnpm --filter @game-judge/api-worker run db:migrate:remote');
    expect(runs).toContain('pnpm --filter @game-judge/api-worker run deploy');
    expect(workerJob.steps.map((step) => step.uses)).not.toContainEqual(
      expect.stringMatching(/^cloudflare\/wrangler-action@/),
    );
  });
});
