import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { Page } from '@playwright/test';

import { PLAYGROUND_BUILD_MS } from '../helpers/budgets';
import { expect, test as base } from './app.fixture';

/** Production dist deliberately excludes the preview. Never serve these fixtures from it. */
async function servePlayground(use: (origin: string) => Promise<void>) {
  const { preview } = await import('vite');
  const root = path.resolve('packages/web');
  const outDir = await mkdtemp(path.join(tmpdir(), 'judge-playground-'));
  try {
    await promisify(execFile)(process.execPath, [path.join(root, 'preview/build.mjs'), outDir], {
      timeout: PLAYGROUND_BUILD_MS,
    });
    const server = await preview({
      root,
      configFile: false,
      build: { outDir },
      preview: { host: '127.0.0.1', port: 0 },
    });
    try {
      const address = server.httpServer.address();
      if (!address || typeof address === 'string')
        throw new Error('Playground server has no TCP address');
      await use(`http://127.0.0.1:${address.port}`);
    } finally {
      await server.close();
    }
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

type OpenScene = (run: (page: Page) => Promise<void>) => Promise<void>;
export const test = base.extend<{ openScene: OpenScene }, { playground: string }>({
  playground: [
    async ({ browserName }, use) => {
      if (browserName !== 'chromium') throw new Error('Playground requires Chromium');
      await servePlayground(use);
    },
    { scope: 'worker', timeout: PLAYGROUND_BUILD_MS },
  ],
  openScene: async ({ context, playground }, use) => {
    await use(async (run) => {
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.route('**/*', (route) => {
        const url = new URL(route.request().url());
        if (url.origin === playground && !/^\/(api|admin)(\/|$)/.test(url.pathname))
          return route.continue();
        errors.push(`Unexpected network request: ${url.origin}${url.pathname}`);
        return route.abort();
      });
      try {
        await run(page);
        expect(errors, 'Offline UI errors').toEqual([]);
      } finally {
        await page.close();
      }
    });
  },
});
