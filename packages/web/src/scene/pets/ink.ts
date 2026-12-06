/**
 * Ink collection pets (`scene/inkCollection.ts`): the set's painted companion, its paper-white
 * halo and faint shadow baked in, bobbing 6 % of its box on a 4.2 s loop.
 */
import type { PetId } from '@game-judge/game-engine/product/rewards';

import type { DecorationSpec, LayerSampler } from '@/scene/decoration';
import { inkBitmap, inkSetOfPet } from '@/scene/inkCollection';

const LOOP_MS = 4200;
const BOB = 0.06;

const bobSampler: LayerSampler = (t, size) => ({
  x: size / 2,
  y: size / 2 - Math.sin(t * Math.PI) ** 2 * BOB * size,
  rotateDeg: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
});

export function inkPet(id: PetId): DecorationSpec {
  const { src } = inkBitmap(inkSetOfPet(id).id, 'pet');
  return {
    id,
    anchor: 'pet',
    nodes: [
      {
        kind: 'layer',
        durationMs: LOOP_MS,
        sample: bobSampler,
        box: (size) => ({ width: size, height: size }),
        children: [{ kind: 'image', art: (size) => ({ width: size, height: size, src }) }],
      },
    ],
  };
}
