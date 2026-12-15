/**
 * Contract: a seat pet drawn from a bitmap shows no plate around it. Every bitmap a pet draws is
 * fully transparent along all four edges (its halo ends inside the canvas instead of being cut
 * straight) and its visible pixels form one connected region (no paper or specks apart from the
 * pet). The ink pets' export (`scripts/mythic-ink/export.py`, `check_pet`) fails on the same
 * conditions; this pins the shipped files.
 */
import { PET_IDS } from '@game-judge/game-engine/product/rewards';
import sharp from 'sharp';

import { bundledAssetPath } from '@/scene/__tests__/bundledAsset';
import type { DecorationNode } from '@/scene/decoration';
import { loadPetSpec } from '@/scene/pets/registry';

/** Any size: image art only scales with it. */
const SIZE = 100;

function imageSources(nodes: readonly DecorationNode[]): string[] {
  return nodes.flatMap((node) => {
    if (node.kind === 'image') return [node.art(SIZE).src];
    if (node.kind === 'layer') return imageSources(node.children ?? []);
    if (node.kind === 'group') return imageSources(node.children);
    return [];
  });
}

interface AlphaMap {
  width: number;
  height: number;
  alpha: Uint8Array;
}

async function alphaMap(src: string): Promise<AlphaMap> {
  const { data, info } = await sharp(bundledAssetPath(src))
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, alpha: new Uint8Array(data) };
}

/** Visible pixels on each edge of the bitmap. */
function visibleOnEdges({ width, height, alpha }: AlphaMap): Record<string, number> {
  const count = (indexes: number[]) => indexes.filter((i) => (alpha[i] ?? 0) > 0).length;
  const range = (n: number) => Array.from({ length: n }, (_, i) => i);
  return {
    top: count(range(width)),
    bottom: count(range(width).map((x) => (height - 1) * width + x)),
    left: count(range(height).map((y) => y * width)),
    right: count(range(height).map((y) => y * width + width - 1)),
  };
}

/** Number of 8-connected regions of visible pixels. */
function visibleRegions({ width, height, alpha }: AlphaMap): number {
  const seen = new Uint8Array(width * height);
  let regions = 0;
  for (let start = 0; start < alpha.length; start += 1) {
    if ((alpha[start] ?? 0) === 0 || seen[start] === 1) continue;
    regions += 1;
    seen[start] = 1;
    const stack = [start];
    while (stack.length > 0) {
      const index = stack.pop() ?? 0;
      const x = index % width;
      const y = (index - x) / width;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if ((alpha[next] ?? 0) === 0 || seen[next] === 1) continue;
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
  }
  return regions;
}

const bitmapPets = await Promise.all(
  [...PET_IDS].map(async (id) => ({ id, sources: imageSources((await loadPetSpec(id)).nodes) })),
).then((pets) => pets.filter((pet) => pet.sources.length > 0));

describe('seat pet bitmaps', () => {
  it('covers the ink pets', () => {
    expect(bitmapPets.length).toBeGreaterThan(0);
  });

  it.each(bitmapPets)('$id is transparent on every edge and draws one region', async (pet) => {
    for (const src of pet.sources) {
      const map = await alphaMap(src);
      expect(visibleOnEdges(map), `${pet.id}: visible pixels on the edges of ${src}`).toEqual({
        top: 0,
        bottom: 0,
        left: 0,
        right: 0,
      });
      expect(visibleRegions(map), `${pet.id}: separate visible regions in ${src}`).toBe(1);
    }
  });
});
