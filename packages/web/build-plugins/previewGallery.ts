import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

import { type Browser, chromium, type Page } from '@playwright/test';
import { type Connect, preview } from 'vite';
import { z } from 'zod';

const catalogue = z.array(
  z.object({
    thumbnail: z.string().regex(/^\/preview\/shots\/[\w-]+\/[\w-]+\.jpg$/),
    link: z.string().startsWith('/preview/?'),
    room: z.boolean(),
  }),
);
type Entry = z.infer<typeof catalogue>[number];

/** Only registered local fixtures can be captured. A single worker bounds memory and request load. */
export async function openGalleryScene(
  page: Page,
  entry: Pick<Entry, 'link' | 'room'>,
  resumeAudio = true,
) {
  const params = new URL(entry.link, 'http://localhost').searchParams;
  const surface = params.get('surface');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(entry.link);
  if (entry.room) await page.getByTestId('room-screen-root').waitFor();
  if (resumeAudio && entry.room && !surface) {
    // Show the phase rather than the returning host's audio gate in the still image.
    const resume = page.getByTestId('alert-button-0').filter({ hasText: /^继续游戏$/ });
    if (await resume.isVisible()) {
      await resume.click();
      await resume.waitFor({ state: 'hidden' });
    }
  }
  if (surface && surface !== 'guide') {
    await page.waitForFunction(
      (name) => document.getElementById('root')?.dataset.surface === name,
      surface,
    );
  }
  if (surface === 'review' || surface === 'night-review') {
    await page.getByTestId('room-review-share').filter({ hasText: '保存／分享' }).waitFor();
  }
  if (params.get('game') !== 'ui-states') {
    await page.getByTestId('loading-screen').waitFor({ state: 'hidden' });
  }
  await page.waitForFunction(() => {
    const text = document.body.innerText.trim();
    return text && !/^正在(打开 Playground|加载界面|加载预览账号)…$/.test(text);
  });
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      Array.from(document.images)
        .filter((image) => image.loading !== 'lazy' && image.currentSrc)
        .map((image) => image.decode()),
    );
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  if (errors.length) throw new Error(errors.join('; '));
  if (
    /页面不存在|页面遇到问题|尚未接入离线预览|未登记的离线请求/.test(
      await page.locator('body').innerText(),
    )
  )
    throw new Error(`预览未就绪：${entry.link}`);
}

async function capture(page: Page, entry: Entry) {
  await openGalleryScene(page, entry);
  return page.screenshot({ type: 'jpeg', quality: 84, animations: 'disabled' });
}

async function createQueue(origin: string, directory: string, warm: boolean) {
  let browser: Browser | undefined;
  const open = async () => {
    browser ??= await chromium.launch();
    const page = await browser.newPage({
      baseURL: origin,
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(8000);
    return page;
  };
  const page = await open();
  let entries: Entry[];
  try {
    await page.goto(`${origin}/preview/?catalogue=gallery`);
    entries = catalogue.parse(
      JSON.parse(await page.getByTestId('playground-catalogue').innerText()),
    );
  } catch (error) {
    await browser?.close();
    throw error;
  } finally {
    await page.close();
  }
  const scenes = new Map(entries.map((entry) => [entry.thumbnail, entry]));
  const background = new Set(warm ? scenes.keys() : []);
  const requested = new Set<string>();
  const jobs = new Map<
    string,
    { resolve: (image: Buffer | null) => void; reject: (error: unknown) => void }[]
  >();
  let running = false;
  let closed = false;

  async function render(key: string) {
    const entry = scenes.get(key);
    if (!entry) throw new Error(`未登记截图：${key}`);
    const file = path.join(directory, key);
    try {
      return await readFile(file);
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    }
    const client = await open();
    try {
      const image = await capture(client, entry);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, image);
      return image;
    } finally {
      await client.close();
    }
  }

  async function drain() {
    if (running || closed) return;
    running = true;
    try {
      while (!closed) {
        const key = requested.values().next().value ?? background.values().next().value;
        if (!key) break;
        requested.delete(key);
        background.delete(key);
        try {
          const image = await render(key);
          for (const job of jobs.get(key) ?? []) job.resolve(image);
        } catch (error) {
          if (!closed) process.stderr.write(`Playground ${key}: ${String(error)}\n`);
          for (const job of jobs.get(key) ?? []) job.reject(error);
        } finally {
          jobs.delete(key);
          requested.delete(key);
        }
      }
    } finally {
      running = false;
      const idle = browser;
      browser = undefined;
      await idle?.close();
    }
  }
  void drain();
  return {
    request(key: string) {
      if (closed || !scenes.has(key)) return null;
      return new Promise<Buffer | null>((resolve, reject) => {
        const waiting = jobs.get(key) ?? [];
        waiting.push({ resolve, reject });
        jobs.set(key, waiting);
        requested.add(key);
        void drain();
      });
    },
    async close() {
      closed = true;
      for (const waiting of jobs.values()) for (const job of waiting) job.resolve(null);
      jobs.clear();
      await browser?.close();
    },
  };
}

/** Serve offline scenes. Only the interactive local server mounts CI review. */
export async function serveGallery(
  root: string,
  outDir: string,
  port: number,
  warm: boolean,
  review?: Connect.NextHandleFunction,
) {
  let current: ReturnType<typeof createQueue> | undefined;
  const server = await preview({
    root,
    configFile: false,
    build: { outDir },
    preview: { host: '127.0.0.1', port, strictPort: true },
    plugins: [
      {
        name: 'playground-screenshots',
        configurePreviewServer(instance) {
          if (review) instance.middlewares.use(review);
          instance.middlewares.use((request, response, next) => {
            const key = request.url?.split('?')[0];
            if (!key?.startsWith('/preview/shots/')) return next();
            if (!current) return response.writeHead(503).end();
            void current
              .then((queue) => queue.request(key))
              .then((image) => {
                if (!image) return response.writeHead(404).end();
                response.writeHead(200, {
                  'Content-Type': 'image/jpeg',
                  'Cache-Control': request.url?.includes('?v=')
                    ? 'private, max-age=31536000, immutable'
                    : 'no-cache',
                });
                response.end(image);
              })
              .catch(next);
          });
        },
      },
    ],
  });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string')
    throw new Error('Playground server has no TCP address');
  const origin = `http://127.0.0.1:${address.port}`;
  const refresh = async () => {
    const html = await readFile(path.join(outDir, 'preview/index.html'));
    const revision = createHash('sha256')
      .update(html)
      .update(openGalleryScene.toString())
      .update(capture.toString())
      .digest('hex');
    const previous = current;
    const cache = warm ? path.join(root, 'node_modules/.cache/playground') : outDir;
    current = createQueue(origin, path.join(cache, revision), warm);
    await (await previous)?.close();
    await current;
  };
  return {
    origin,
    refresh,
    async close() {
      try {
        await (await current)?.close();
      } finally {
        await server.close();
      }
    },
  };
}
