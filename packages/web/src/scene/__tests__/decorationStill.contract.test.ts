/**
 * Contract: every avatar frame and every seat pet in the reward catalog has a static still — the
 * pack opening's tilting cards show it where the live stage cannot follow — and the
 * still is a well-formed SVG document that draws something, with art that overflows its anchor box
 * kept inside the still's view instead of cut straight. Ink collection bitmaps are fetched
 * from the bundled asset files, read from disk here.
 */
import { readFile } from 'node:fs/promises';

import { FRAME_IDS, PET_IDS } from '@game-judge/game-engine/product/rewards';

import { bundledAssetPath } from '@/scene/__tests__/bundledAsset';
import { decorationStillUrl } from '@/scene/decorationStill';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';

const STILL_SIZE = 140;
const DATA_URL_PREFIX = 'data:image/svg+xml;charset=utf-8,';
const DRAWING_ELEMENTS = 'path, rect, circle, ellipse, polygon, polyline, line, image, text, use';

/**
 * The file as a fetch response whose body reads as the page's own `Blob`: Node's `Response`
 * yields a Node `Blob`, which jsdom's `FileReader` rejects.
 */
async function fetchBundledAsset(url: string): Promise<Response> {
  const bytes = await readFile(bundledAssetPath(url));
  return Object.assign(new Response(null, { status: 200 }), {
    blob: () => Promise.resolve(new Blob([bytes], { type: 'image/webp' })),
  });
}

function expectDrawnSvg(url: string): Document {
  expect(url.startsWith(DATA_URL_PREFIX)).toBe(true);
  const markup = decodeURIComponent(url.slice(DATA_URL_PREFIX.length));
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(document.querySelector('parsererror')).toBeNull();
  expect(document.documentElement.tagName).toBe('svg');
  expect(document.querySelectorAll(DRAWING_ELEMENTS).length).toBeGreaterThan(0);
  return document;
}

describe('decoration stills', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(fetchBundledAsset));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([...FRAME_IDS])('frame %s has a still', async (id) => {
    expectDrawnSvg(await decorationStillUrl(await loadFrameSpec(id), STILL_SIZE));
  });

  it.each([...PET_IDS])('pet %s has a still', async (id) => {
    const spec = await loadPetSpec(id);
    const document = expectDrawnSvg(await decorationStillUrl(spec, STILL_SIZE));
    const bleed = STILL_SIZE * (spec.overflow ?? 0);
    const side = STILL_SIZE + 2 * bleed;
    expect(document.documentElement.getAttribute('viewBox')).toBe(
      `${-bleed} ${-bleed} ${side} ${side}`,
    );
    for (const image of document.querySelectorAll('image')) {
      expect(
        Number(image.getAttribute('width')),
        `${id}: bitmap wider than its still`,
      ).toBeLessThanOrEqual(side);
    }
  });
});
