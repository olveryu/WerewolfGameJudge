/**
 * Contract: every avatar frame and every seat pet in the reward catalog has a static still — the
 * pack opening's tilting cards show it where the live stage cannot follow — and the
 * still is a well-formed SVG document that draws something.
 */
import { FRAME_IDS, ROLE_REVEAL_EFFECT_IDS } from '@game-judge/game-engine/product/rewards';

import { decorationStillUrl } from '@/scene/decorationStill';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';

const STILL_SIZE = 140;
const DATA_URL_PREFIX = 'data:image/svg+xml;charset=utf-8,';
const DRAWING_ELEMENTS = 'path, rect, circle, ellipse, polygon, polyline, line, image, text, use';

function expectDrawnSvg(url: string): void {
  expect(url.startsWith(DATA_URL_PREFIX)).toBe(true);
  const markup = decodeURIComponent(url.slice(DATA_URL_PREFIX.length));
  const document = new DOMParser().parseFromString(markup, 'image/svg+xml');
  expect(document.querySelector('parsererror')).toBeNull();
  expect(document.documentElement.tagName).toBe('svg');
  expect(document.querySelectorAll(DRAWING_ELEMENTS).length).toBeGreaterThan(0);
}

describe('decoration stills', () => {
  it.each([...FRAME_IDS])('frame %s has a still', async (id) => {
    expectDrawnSvg(decorationStillUrl(await loadFrameSpec(id), STILL_SIZE));
  });

  it.each([...ROLE_REVEAL_EFFECT_IDS])('pet %s has a still', async (id) => {
    expectDrawnSvg(decorationStillUrl(await loadPetSpec(id), STILL_SIZE));
  });
});
