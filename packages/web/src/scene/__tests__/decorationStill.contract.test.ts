/**
 * Contract: every avatar frame and every seat pet in the reward catalog has a static still — the
 * reward stills are baked from it (`scripts/reward-thumbs/`) — and the
 * still is a well-formed SVG document that draws something, with art that overflows its anchor box
 * kept inside the still's view instead of cut straight, and no layer hidden at the still's moment. Ink collection bitmaps are fetched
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

/** Rounding slack of the still's coordinates, in px. */
const EPSILON = 1e-6;

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function viewBox(svg: Element): Bounds {
  const [left = 0, top = 0, width = 0, height = 0] = (svg.getAttribute('viewBox') ?? '')
    .split(' ')
    .map(Number);
  return { left, top, right: left + width, bottom: top + height };
}

/**
 * An `<image>`'s box in the document's user space, applying its ancestors' `translate` and
 * `scale` transforms (stills place pets without rotation).
 */
function placedBounds(image: Element): Bounds {
  let corners = [
    [0, 0],
    [Number(image.getAttribute('width')), Number(image.getAttribute('height'))],
  ];
  for (let node = image.parentElement; node?.tagName === 'g'; node = node.parentElement) {
    const steps = [...(node.getAttribute('transform') ?? '').matchAll(/(\w+)\(([^)]*)\)/g)];
    for (const [, name, args] of steps.reverse()) {
      const [a = 0, b = a] = (args ?? '').split(' ').map(Number);
      if (name === 'translate') corners = corners.map(([x = 0, y = 0]) => [x + a, y + b]);
      else if (name === 'scale') corners = corners.map(([x = 0, y = 0]) => [x * a, y * b]);
      else if (name === 'rotate') expect(a, 'stills place pets without rotation').toBe(0);
    }
  }
  const xs = corners.map(([x = 0]) => x);
  const ys = corners.map(([, y = 0]) => y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

function expectDrawnSvg(url: string): Document {
  expect(url.startsWith(DATA_URL_PREFIX)).toBe(true);
  const markup = decodeURIComponent(url.slice(DATA_URL_PREFIX.length));
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(document.querySelector('parsererror')).toBeNull();
  expect(document.documentElement.tagName).toBe('svg');
  expect(document.querySelectorAll(DRAWING_ELEMENTS).length).toBeGreaterThan(0);
  // A layer invisible at the still's moment drops its art from the still: a pulsing layer
  // declares the moment that shows it (`LayerNode.stillAt`).
  for (const layer of document.querySelectorAll('g[opacity]')) {
    expect(Number(layer.getAttribute('opacity')), 'a layer hidden in the still').toBeGreaterThan(0);
  }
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

  it.each([...PET_IDS])('pet %s has a still that shows all of its bitmap', async (id) => {
    const document = expectDrawnSvg(await decorationStillUrl(await loadPetSpec(id), STILL_SIZE));
    const view = viewBox(document.documentElement);
    for (const image of document.querySelectorAll('image')) {
      const placed = placedBounds(image);
      expect(placed.left, `${id}: bitmap cut on the left`).toBeGreaterThanOrEqual(
        view.left - EPSILON,
      );
      expect(placed.top, `${id}: bitmap cut on the top`).toBeGreaterThanOrEqual(view.top - EPSILON);
      expect(placed.right, `${id}: bitmap cut on the right`).toBeLessThanOrEqual(
        view.right + EPSILON,
      );
      expect(placed.bottom, `${id}: bitmap cut on the bottom`).toBeLessThanOrEqual(
        view.bottom + EPSILON,
      );
    }
  });
});
