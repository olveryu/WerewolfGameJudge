import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { type Browser, expect, type Page, test } from '@playwright/test';

import {
  FRAME_IDS,
  PET_IDS,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '../../packages/game-engine/src/product/rewards/catalog';

/**
 * Bakes the reward stills (`RewardStill`) from `/__bench/scene?thumb=<kind>:<id>`:
 * - Seat flairs and seat entrances (the Pixi-only rewards): the gacha preview tile with its white
 *   plate, on a faked clock, so a frame at a given time is the same on every run.
 * - Avatar frames and seat pets: their spec's SVG still, rasterised (final mode only; a still has
 *   no frames to pick between).
 *
 * - `THUMB_MODE=final` (default): one still per id at the frame its spec declares
 *   (`thumbFraction` ?? `ENTRANCE_THUMB_FRACTION`, `FLAIR_THUMB_FRACTION`), 288×288 WebP q85,
 *   into `assets/reward-thumbs/<kind>/<id>.webp` (an SVG still: the shot of the same size).
 *   An entrance's effect layers are magnified by its spec's `thumbEffectScale` (default 1).
 * - `THUMB_MODE=candidates`: 192px PNG frames at `THUMB_FRACTIONS` × `THUMB_EFFECT_SCALES` for
 *   every target into `reward-thumbs-out/<kind>/<id>@<pct>x<scale>.png`, to pick `thumbFraction`
 *   and `thumbEffectScale` overrides from (no scale list = the spec's own scale, written `x0`).
 *
 * `THUMB_TARGETS` (comma list of `<kind>:<id>`) limits the run.
 */
const TILE_SIZE = 64;
/** The shot is the tile plus a quarter tile each side: 96 CSS px × 3 = the 288px still. */
const FINAL_SCALE = 3;
const CANDIDATE_SCALE = 2;
const STEP_MS = 16;
/**
 * A static flair (no looping node, timeline 0) looks the same on every frame once its artwork is
 * drawn. The stage shows a decoration only after every bitmap has rasterised, so the bake waits
 * for the page's requests to settle, then advances this much clock frame by frame (each step a
 * round trip, so decoding finishes in real time) before the still.
 */
const STATIC_SETTLE_MS = 480;
const WEBP_QUALITY = 0.85;
const ROOT = path.resolve(__dirname, '../..');
const FINAL_DIR = path.join(ROOT, 'assets/reward-thumbs');
const CANDIDATE_DIR = path.join(ROOT, 'reward-thumbs-out');

const mode = process.env.THUMB_MODE ?? 'final';
if (mode !== 'final' && mode !== 'candidates') {
  throw new Error(`THUMB_MODE: "${mode}"; use final or candidates`);
}

function listEnv(name: string): readonly string[] | null {
  const value = process.env[name];
  return value === undefined || value === '' ? null : value.split(',');
}

const targets = listEnv('THUMB_TARGETS') ?? [
  ...FRAME_IDS.map((id) => `frame:${id}`),
  ...SEAT_FLAIR_IDS.map((id) => `seatFlair:${id}`),
  ...SEAT_ANIMATION_IDS.map((id) => `seatAnimation:${id}`),
  ...PET_IDS.map((id) => `pet:${id}`),
];

/** Kinds baked from their spec's SVG still rather than a timeline frame. */
const SVG_KINDS: ReadonlySet<string> = new Set(['frame', 'pet']);
const candidateFractions = (
  listEnv('THUMB_FRACTIONS') ?? ['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9']
)
  .map((value) => {
    const fraction = Number(value);
    if (!(fraction > 0 && fraction < 1)) throw new Error(`THUMB_FRACTIONS: bad "${value}"`);
    return fraction;
  })
  .sort((a, b) => a - b);
/** Candidate magnifications; `null` = the spec's own `thumbEffectScale`. */
const candidateScales: readonly (number | null)[] = (listEnv('THUMB_EFFECT_SCALES') ?? []).map(
  (value) => {
    const scale = Number(value);
    if (!(scale > 0)) throw new Error(`THUMB_EFFECT_SCALES: bad "${value}"`);
    return scale;
  },
);

/**
 * Advances the paused clock one frame at a time until `ready` holds in the page, so the scene's
 * first tick lands on a known frame. Fails with the target named when it never does.
 */
async function stepUntil(page: Page, target: string, ready: () => boolean): Promise<void> {
  for (let frames = 0; frames < 2000; frames += 1) {
    if (await page.evaluate(ready)) return;
    await page.clock.runFor(STEP_MS);
  }
  throw new Error(`[reward-thumbs] ${target}: tile never became ready`);
}

/** PNG bytes → WebP at `quality` through the browser's own encoder (no image dependency). */
async function toWebp(page: Page, png: Buffer): Promise<Buffer> {
  const base64 = await page.evaluate(
    async ({ data, quality }) => {
      const blob = await (await fetch(`data:image/png;base64,${data}`)).blob();
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(bitmap, 0, 0);
      const webp = await canvas.convertToBlob({ type: 'image/webp', quality });
      const bytes = new Uint8Array(await webp.arrayBuffer());
      let binary = '';
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { data: png.toString('base64'), quality: WEBP_QUALITY },
  );
  return Buffer.from(base64, 'base64');
}

const log: Record<string, unknown>[] = [];

test.afterAll(() => {
  mkdirSync(CANDIDATE_DIR, { recursive: true });
  writeFileSync(
    path.join(CANDIDATE_DIR, `bake-log-${mode}-${process.pid}.json`),
    JSON.stringify(log, null, 1),
  );
});

test.describe.configure({ mode: 'parallel' });

/** Opens the target's tile on a fresh page and context, at its first scene frame. */
async function openTile(browser: Browser, target: string, kind: string, scale: number | null) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: mode === 'final' ? FINAL_SCALE : CANDIDATE_SCALE,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  const scaleParam = scale === null ? '' : `&effectScale=${scale}`;
  await page.goto(
    `/__bench/scene?thumb=${encodeURIComponent(target)}&size=${TILE_SIZE}${scaleParam}`,
  );
  await page.addStyleTag({ content: 'html,body,#root,main{background:transparent!important}' });
  // The tile is mounted and the stage canvas attached: the next frame is the scene's first.
  await stepUntil(
    page,
    target,
    () =>
      document.querySelector('.thumb-bench-host canvas') !== null &&
      document.querySelector('[data-testid="reward-thumb"]') !== null,
  );
  if (kind === 'seatAnimation') {
    // An entrance's first frame poses the avatar: frame time 0 is that tick.
    await stepUntil(
      page,
      target,
      () => document.querySelector('.resident-tile-avatar[data-entrance-pose]') !== null,
    );
  }
  return { context, page, errors };
}

/** Shoots a frame's or pet's SVG still once its image has decoded. */
async function bakeSvgStill(browser: Browser, target: string, kind: string, id: string) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: FINAL_SCALE,
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`/__bench/scene?thumb=${encodeURIComponent(target)}&size=${TILE_SIZE}`);
  await page.addStyleTag({ content: 'html,body,#root,main{background:transparent!important}' });
  const image = page.locator('img[data-thumb-svg]');
  await expect(image, `${target}: SVG still`).toBeVisible();
  await image.evaluate((element: HTMLImageElement) => element.decode());
  const png = await page.locator('.thumb-bench-host').screenshot({ omitBackground: true });
  const dir = path.join(FINAL_DIR, kind);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.webp`), await toWebp(page, png));
  log.push({ target, svg: true, errors });
  expect(errors, `${target}: page errors`).toEqual([]);
  await context.close();
}

for (const target of targets) {
  test(target, async ({ browser }) => {
    const [kind, id] = target.split(':');
    if (kind === undefined || id === undefined) throw new Error(`bad target "${target}"`);
    if (SVG_KINDS.has(kind)) {
      test.skip(mode === 'candidates', `${target}: an SVG still has no frames to pick between`);
      await bakeSvgStill(browser, target, kind, id);
      return;
    }
    const scales = mode === 'final' || candidateScales.length === 0 ? [null] : candidateScales;
    for (const scale of scales) {
      const { context, page, errors } = await openTile(browser, target, kind, scale);
      const box = page.getByTestId('reward-thumb');
      const host = page.locator('.thumb-bench-host');
      const timelineMs = Number(await box.getAttribute('data-thumb-timeline-ms'));
      const declared = Number(await box.getAttribute('data-thumb-fraction'));
      const effectScale = Number(await box.getAttribute('data-thumb-effect-scale'));
      const isStatic = kind === 'seatFlair' && timelineMs === 0;
      expect(timelineMs > 0 || isStatic, `${target}: timeline ${timelineMs}`).toBe(true);
      expect(declared > 0 && declared < 1, `${target}: fraction ${declared}`).toBe(true);
      expect(effectScale > 0, `${target}: effect scale ${effectScale}`).toBe(true);
      const fractions = mode === 'final' || isStatic ? [declared] : candidateFractions;
      let atMs = 0;
      if (isStatic) {
        await page.waitForLoadState('networkidle');
        for (let settled = 0; settled < STATIC_SETTLE_MS; settled += STEP_MS) {
          await page.clock.runFor(STEP_MS);
        }
      }
      for (const fraction of fractions) {
        const wantMs = Math.round(fraction * timelineMs);
        if (wantMs > atMs) {
          await page.clock.runFor(wantMs - atMs);
          atMs = wantMs;
        }
        const png = await host.screenshot({ omitBackground: true });
        if (mode === 'final') {
          const dir = path.join(FINAL_DIR, kind);
          mkdirSync(dir, { recursive: true });
          writeFileSync(path.join(dir, `${id}.webp`), await toWebp(page, png));
        } else {
          const dir = path.join(CANDIDATE_DIR, kind);
          mkdirSync(dir, { recursive: true });
          const pct = String(Math.round(fraction * 100)).padStart(2, '0');
          writeFileSync(path.join(dir, `${id}@${pct}x${scale ?? 0}.png`), png);
        }
      }
      log.push({ target, timelineMs, declared, effectScale, errors });
      expect(errors, `${target}: page errors`).toEqual([]);
      await context.close();
    }
  });
}
