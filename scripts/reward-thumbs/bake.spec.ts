import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

/** One tile frame per screenshot; `frame time` is ms since the tile's scene first drew. */
const TILE_SIZE = 64;
const SCALE = 4;
const STEP_MS = 16;
const OUT = path.resolve(__dirname, '../../reward-thumbs-out');

const DEFAULT_TARGETS = [
  'seatFlair:pulseTeal',
  'seatFlair:orbitAmber',
  'seatFlair:constellationBlue',
  'seatFlair:emberGlow',
  'seatFlair:fireRing',
  'seatFlair:nightSanctum',
  'seatAnimation:fadeBlueEnter',
  'seatAnimation:spinPurpleEnter',
  'seatAnimation:lightningGreenEnter',
  'seatAnimation:wolfClawEnter',
  'seatAnimation:wolfKingEntry',
  'seatAnimation:throneArrival',
  'frame:starNebula',
  'roleRevealEffect:roulette',
];
const DEFAULT_FRACTIONS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

function listEnv(name: string, fallback: readonly string[]): readonly string[] {
  const value = process.env[name];
  return value === undefined || value === '' ? fallback : value.split(',');
}

const targets = listEnv('THUMB_TARGETS', DEFAULT_TARGETS);
const fractions = listEnv('THUMB_FRACTIONS', DEFAULT_FRACTIONS.map(String)).map((value) => {
  const fraction = Number(value);
  if (!(fraction >= 0 && fraction < 1)) throw new Error(`THUMB_FRACTIONS: bad "${value}"`);
  return fraction;
});

/**
 * Advances the paused clock one frame at a time until `ready` holds in the page, so the scene's
 * first tick lands on a known frame. Fails with the target named when it never does.
 */
async function stepUntil(page: Page, target: string, ready: () => boolean): Promise<number> {
  for (let frames = 0; frames < 2000; frames += 1) {
    if (await page.evaluate(ready)) return frames;
    await page.clock.runFor(STEP_MS);
  }
  throw new Error(`[reward-thumbs] ${target}: tile never became ready`);
}

const log: Record<string, unknown>[] = [];

test.afterAll(() => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(path.join(OUT, 'bake-log.json'), JSON.stringify(log, null, 1));
});

/**
 * `tile`: the preview tile as the product shows it (surface + border). `bare`: the same scene with
 * the tile's own surface and border cleared, for a reward card's dark art window.
 */
const SURFACES = ['tile', 'bare'] as const;
const BARE_TILE_CSS =
  '.resident-tile{background:transparent!important;border-color:transparent!important}';

for (const surface of SURFACES)
  for (const target of targets) {
    test(`${surface} ${target}`, async ({ browser }) => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: SCALE,
      });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
      await page.goto(`/__bench/scene?thumb=${encodeURIComponent(target)}&size=${TILE_SIZE}`);
      await page.addStyleTag({
        content: 'html,body,#root,main{background:transparent!important}',
      });
      if (surface === 'bare') await page.addStyleTag({ content: BARE_TILE_CSS });
      const box = page.getByTestId('reward-thumb');
      const host = page.locator('.thumb-bench-host');
      // The tile is mounted and the stage canvas attached: the next frame is the scene's first.
      const waitFrames = await stepUntil(
        page,
        target,
        () =>
          document.querySelector('.thumb-bench-host canvas') !== null &&
          document.querySelector('[data-testid="reward-thumb"]') !== null,
      );
      const isEntrance = target.startsWith('seatAnimation:');
      if (isEntrance) {
        // An entrance's first frame poses the avatar: frame time 0 is that tick.
        await stepUntil(
          page,
          target,
          () => document.querySelector('.resident-tile-avatar[data-entrance-pose]') !== null,
        );
      }
      const timelineMs = Number(await box.getAttribute('data-thumb-timeline-ms'));
      expect(Number.isFinite(timelineMs), `${target}: timeline`).toBe(true);
      const [kind, id] = target.split(':');
      const dir = path.join(OUT, surface, kind ?? 'unknown');
      mkdirSync(dir, { recursive: true });
      let atMs = 0;
      const shots: { fraction: number; atMs: number; file: string }[] = [];
      for (const fraction of [...fractions].sort((a, b) => a - b)) {
        const wantMs = Math.round(fraction * timelineMs);
        if (wantMs > atMs) {
          await page.clock.runFor(wantMs - atMs);
          atMs = wantMs;
        }
        const file = `${id}@${String(Math.round(fraction * 100)).padStart(2, '0')}.png`;
        await host.screenshot({ path: path.join(dir, file), omitBackground: true });
        shots.push({ fraction, atMs, file });
      }
      log.push({ surface, target, timelineMs, waitFrames, shots, errors });
      expect(errors, `${target}: page errors`).toEqual([]);
      await context.close();
    });
  }
