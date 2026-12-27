import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { platform, release, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

import { createSeededRng } from '../packages/game-engine/src/platform/random/random.ts';
import { TESTIDS } from '../packages/web/src/testids.ts';
import { captureViewing, viewingPlan } from './lib/viewingReplay.mjs';
import { digest, fileDigest, pinSource } from './lib/visualSnapshot.mjs';
import { renderReview } from './visual-review.mjs';

const requireWeb = createRequire(resolve('packages/web/package.json'));
// Use the visual project's software raster policy without loading its server or baseline config.
const args = [
  '--disable-gpu',
  '--disable-gpu-rasterization',
  '--num-raster-threads=1',
  '--disable-partial-raster',
  '--force-color-profile=srgb',
  '--disable-skia-runtime-opts',
  '--disable-lcd-text',
];
const options = {
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 1,
  hasTouch: true,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
  colorScheme: 'light',
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
};

function environment(browser) {
  return {
    options,
    args,
    browser: browser.version(),
    playwright: requireWeb('@playwright/test/package.json').version,
    node: process.version,
    os: [platform(), release(), process.arch],
    vite: requireWeb('vite/package.json').version,
    lock: fileDigest('pnpm-lock.yaml'),
    tool: digest(
      [
        'scripts/visual-replay.mjs',
        'scripts/lib/viewingReplay.mjs',
        'scripts/lib/visualSnapshot.mjs',
        'packages/game-engine/src/platform/random/random.ts',
        'packages/web/src/testids.ts',
        'node_modules/.pnpm/lock.yaml',
      ].map(fileDigest),
    ),
    seed: 'fixture',
    clock: 1_000_000,
  };
}

async function capture(page, origin, output, side, pilot) {
  await page.goto(`${origin}/preview/?catalogue`);
  const catalogue = JSON.parse(await page.getByTestId(TESTIDS.playgroundCatalogue).innerText());
  const runtime = await page.evaluate(() => {
    const { navigator, document, devicePixelRatio, innerWidth, innerHeight, matchMedia } =
      globalThis;
    const context = document.createElement('canvas').getContext('2d');
    const metrics = ['system-ui', 'serif', 'sans-serif'].map((family) => {
      context.font = `16px ${family}`;
      return context.measureText('查看身份 0123456789 ABC').width;
    });
    return {
      viewport: { width: innerWidth, height: innerHeight },
      deviceScaleFactor: devicePixelRatio,
      locale: navigator.language,
      timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone,
      hasTouch: navigator.maxTouchPoints > 0,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      light: matchMedia('(prefers-color-scheme: light)').matches,
      metrics,
    };
  });
  const { metrics, ...observed } = runtime;
  assert.deepEqual(observed, {
    viewport: options.viewport,
    deviceScaleFactor: options.deviceScaleFactor,
    locale: options.locale,
    timezoneId: options.timezoneId,
    hasTouch: options.hasTouch,
    reducedMotion: true,
    light: true,
  });
  const plan = viewingPlan(catalogue, pilot);
  const rows = [];
  const interactions = [];
  const guests = new Map();
  for (const item of plan) {
    const { state } = item;
    const { group, actor, checkpoint } = state;
    const image = `${side}-${group}-${actor}-${checkpoint}.png`;
    const path = join(output, image);
    const guest = guests.get(group);
    const data = await captureViewing(page, origin, { ...item, guest }, path).catch((cause) => {
      throw new Error(`Unsupported or failed checkpoint ${image}`, { cause });
    });
    if (actor === 'host' && !item.viewed.length) {
      const user = await page.evaluate(
        () => globalThis.previewSession.read().state.roster[1].userId,
      );
      if (!item.words) {
        assert(user, `Missing guest: ${group}`);
        guests.set(group, user);
      }
    }
    const { facts, text, buttons } = data;
    rows.push({ state, facts, hash: fileDigest(path), content: { image, text, buttons } });
    if (actor === 'guest' && item.viewed.length === item.total) {
      await captureViewing(page, origin, { ...item, guest, viewed: [1] }, null);
      interactions.push(await captureViewing(page, origin, { ...item, guest, viewed: [0] }, null));
      console.log(`${side} ${group}: fixture checkpoints + separate first-view tap verified`);
    }
  }
  return { rows, interactions, fontProbe: digest(metrics) };
}

async function collect(browser, root, output, side, pilot) {
  const { preview } = await import(pathToFileURL(requireWeb.resolve('vite')).href);
  const web = join(root, 'packages/web');
  const outDir = join(root, 'dist');
  const start = performance.now();
  execFileSync(process.execPath, [join(web, 'preview/build.mjs'), outDir], {
    cwd: web,
    timeout: 240_000,
    stdio: 'inherit',
    env: { PATH: process.env.PATH, HOME: root, TZ: 'UTC', NODE_ENV: 'production' },
  });
  console.log(`${side} build ${Math.round(performance.now() - start)}ms`);
  const server = await preview({
    root: web,
    configFile: false,
    build: { outDir },
    preview: { host: '127.0.0.1', port: 0 },
  });
  try {
    const address = server.httpServer.address();
    assert(address && typeof address !== 'string');
    const origin = `http://127.0.0.1:${address.port}`;
    const page = await browser.newPage(options);
    // As in the Avalon visual fixture, only the synthetic offline deal uses seeded draws.
    const rng = createSeededRng('fixture:avalon');
    await page.addInitScript(
      (draws) => {
        if (new URLSearchParams(globalThis.location.search).get('game') !== 'avalon') return;
        let index = 0;
        Object.defineProperty(globalThis.crypto, 'getRandomValues', {
          value(array) {
            if (!(array instanceof Uint32Array) || index + array.length > draws.length)
              throw new Error('Unexpected Avalon fixture draw');
            for (let i = 0; i < array.length; i++) array[i] = draws[index++];
            return array;
          },
        });
      },
      Array.from({ length: 256 }, () => Math.floor(rng() * 0x100000000)),
    );
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('response', (response) => {
      if (response.status() >= 400)
        errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (
        url.origin === origin &&
        route.request().method() === 'GET' &&
        /^\/(assets|preview)\//.test(url.pathname)
      )
        return route.continue();
      errors.push(`Blocked request ${url.origin}${url.pathname}`);
      return route.abort();
    });
    await page.routeWebSocket('**/*', (socket) => {
      errors.push('Blocked WebSocket');
      return socket.close();
    });
    const before = performance.now();
    try {
      const result = await capture(page, origin, output, side, pilot);
      console.log(
        `${side} ${result.rows.length} captures ${Math.round(performance.now() - before)}ms`,
      );
      return result;
    } finally {
      await page.close();
      assert.deepEqual(errors, [], 'Playground errors: ' + errors.join('; '));
    }
  } finally {
    await server.close();
  }
}

function publish(output, sources, environment, [left, right], interactions) {
  const control =
    sources[0].revision === sources[1].revision &&
    sources[0].inputDigest === sources[1].inputDigest;
  assert.equal(left.length, right.length);
  const entries = left.map(({ state, facts, content, hash }, index) => {
    const other = right[index];
    assert.equal(fileDigest(join(output, content.image)), hash, `Image drift: ${content.image}`);
    assert.equal(
      fileDigest(join(output, other.content.image)),
      other.hash,
      `Image drift: ${other.content.image}`,
    );
    assert.deepEqual(other.state, state);
    assert.deepEqual(other.facts, facts);
    if (control) {
      if (other.hash !== hash) {
        const pixels = (image) => PNG.sync.read(readFileSync(join(output, image))).data;
        const a = pixels(content.image);
        const b = pixels(other.content.image);
        const rows = new Set();
        for (let i = 0; i < a.length; i++)
          if (a[i] !== b[i]) rows.add(Math.floor(i / (state.width * 4)));
        throw new Error(
          `Cold control drift at ${content.image}: ${rows.size} rows, y=${Math.min(...rows)}–${Math.max(...rows)}`,
        );
      }
      assert.equal(other.content.text, content.text);
      assert.deepEqual(other.content.buttons, content.buttons);
    }
    const pair = {
      version: 1,
      purpose: 'revision',
      left: { state, source: sources[0] },
      right: { state: other.state, source: sources[1] },
    };
    return {
      pair,
      title: `${state.group} · ${state.actor} · ${state.checkpoint}`,
      note: `离线引擎夹具 · ${state.seat + 1} 号本人${facts.mine ? '已' : '未'}看 · 已看座位：${facts.viewed.map((n) => n + 1).join('、') || '无'}。非点击截图或服务端凭证。`,
      left: content,
      right: other.content,
    };
  });
  const write = (name, data) => writeFileSync(join(output, name), data, { flag: 'wx' });
  if (!control) {
    write('pairs.json', JSON.stringify(entries, null, 2));
    write('review.html', renderReview(join(output, 'pairs.json')));
  }
  const describe = ({ state, facts, hash, content }) => ({
    state,
    facts,
    hash,
    image: content.image,
    textDigest: digest(content.text),
    buttons: content.buttons,
  });
  write(
    'report.json',
    JSON.stringify(
      {
        control,
        sources,
        environment,
        fixture: 'offline-engine',
        interactions,
        left: left.map(describe),
        right: right.map(describe),
        unsupported: ['observer and unseated captures', 'live commits', 'other phases and games'],
      },
      null,
      2,
    ),
  );
}

if (import.meta.main) {
  const [left, right, directory, option, ...extra] = process.argv.slice(2);
  if (!directory || extra.length || (option && option !== '--pilot'))
    throw new Error('Usage: node scripts/visual-replay.mjs LEFT RIGHT NEW_DIRECTORY [--pilot]');
  const output = resolve(directory);
  const parent = relative(process.cwd(), realpathSync(dirname(output)));
  assert(
    parent === '..' || parent.startsWith('../'),
    'Choose a new output directory outside the repository',
  );
  const snapshots = [left, right].map(pinSource);
  mkdirSync(output, { mode: 0o700 });
  let completed = false;
  try {
    const browser = await chromium.launch({ args });
    try {
      const env = environment(browser);
      const environmentDigest = digest(env);
      const results = [];
      for (const [index, snapshot] of snapshots.entries()) {
        const root = mkdtempSync(join(tmpdir(), 'visual-replay-'));
        try {
          snapshot.extract(root);
          results.push(
            await collect(browser, root, output, index === 0 ? 'left' : 'right', Boolean(option)),
          );
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
      assert.equal(
        digest(environment(browser)),
        environmentDigest,
        'Rendering environment changed',
      );
      assert.equal(results[0].fontProbe, results[1].fontProbe, 'Rendering font metrics changed');
      const measured = { ...env, fontProbe: results[0].fontProbe };
      const before = performance.now();
      publish(
        output,
        snapshots.map(({ source }) => ({ ...source, environmentDigest: digest(measured) })),
        measured,
        results.map(({ rows }) => rows),
        results.map(({ interactions }) => interactions),
      );
      snapshots.forEach((snapshot) => snapshot.verify());
      console.log(`Comparison and packaging ${Math.round(performance.now() - before)}ms`);
      completed = true;
    } finally {
      await browser.close();
    }
  } finally {
    if (!completed) rmSync(output, { recursive: true, force: true });
  }
}
