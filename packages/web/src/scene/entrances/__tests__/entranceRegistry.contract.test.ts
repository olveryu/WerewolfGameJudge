/**
 * Contract: every reward-catalog seat animation loads an entrance spec under its own id that
 * draws at every moment of its play (path data parses, geometry is finite), completes before it
 * settles, and leaves the plain avatar behind once settled.
 */
import { SEAT_ANIMATION_IDS } from '@game-judge/game-engine/product/rewards';
import { GraphicsContext, Texture } from 'pixi.js';

import type { EntranceImages, EntranceLayer } from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { entranceImageLookup } from '@/scene/stageEntrance';

/** The seat tile's border box on a 390 px phone. */
const TILE_SIZE = 76.5;
const STEP_MS = 50;

function drawLayer(layer: EntranceLayer, ms: number, images: EntranceImages): void {
  const context = new GraphicsContext();
  if (typeof layer === 'function') {
    layer(context, ms, TILE_SIZE, images);
  } else {
    expect(Number.isFinite(layer.groupOpacity(ms))).toBe(true);
    layer.draw(context, ms, TILE_SIZE, images);
  }
  context.destroy();
}

describe('seat entrance registry', () => {
  it('parts the painted forge doors and clears both by the end', async () => {
    const spec = await loadEntranceSpec('furnaceGateArrival');
    const { above, completeMs } = spec;
    if (typeof above !== 'function') throw new Error('Forge entrance requires an above layer');
    const images = entranceImageLookup(
      spec.id,
      new Map((spec.images ?? []).map((src) => [src, Texture.WHITE])),
    );
    const panelsAt = (ms: number) => {
      const context = new GraphicsContext();
      above(context, ms, TILE_SIZE, images);
      const panels = context.instructions
        .filter((instruction) => instruction.action === 'texture')
        .map(({ data }) => ({ x: data.dx, width: data.dw }));
      context.destroy();
      return panels;
    };
    const closed = panelsAt(0);
    expect(closed).toHaveLength(2);
    const [left, right] = closed;
    expect(left!.x + left!.width).toBeCloseTo(right!.x);

    const [openingLeft, openingRight] = panelsAt(completeMs * 0.67);
    expect(openingLeft!.x).toBeLessThan(left!.x);
    expect(openingRight!.x).toBeGreaterThan(right!.x);
    expect(panelsAt(completeMs)).toEqual([]);
  });

  it.each([...SEAT_ANIMATION_IDS])('%s plays from start to settle', async (id) => {
    const spec = await loadEntranceSpec(id);
    expect(spec.id).toBe(id);
    expect(spec.completeMs).toBeGreaterThan(0);
    expect(spec.settleMs).toBeGreaterThanOrEqual(spec.completeMs);
    // Only the bitmaps the spec declares are decoded, so drawing any other one throws.
    const images = entranceImageLookup(
      id,
      new Map((spec.images ?? []).map((src) => [src, Texture.WHITE])),
    );
    for (let ms = 0; ms <= spec.completeMs + STEP_MS; ms += STEP_MS) {
      for (const pose of spec.avatar(ms, TILE_SIZE)) {
        for (const value of Object.values(pose)) expect(Number.isFinite(value)).toBe(true);
      }
      if (spec.beneath) drawLayer(spec.beneath, ms, images);
      if (spec.above) drawLayer(spec.above, ms, images);
    }
    const settled = spec.avatar(spec.settleMs, TILE_SIZE).at(-1);
    expect(settled).toBeDefined();
    const { opacity, translateX, translateY, scale, rotateDeg, rotateYDeg, clipTop, clipRight } =
      settled!;
    expect([opacity, scale, clipTop, clipRight]).toEqual([1, expect.any(Number), 0, 0]);
    for (const value of [translateX, translateY, rotateDeg, rotateYDeg]) {
      expect(value).toBeCloseTo(0, 6);
    }
    expect(scale).toBeCloseTo(1, 6);
  });
});
