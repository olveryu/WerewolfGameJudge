/**
 * Ink collection pets (`scene/inkCollection.ts`): the set's painted companion, its paper-white
 * halo and faint shadow baked in, bobbing 6 % of its box on a 4.2 s loop.
 *
 * The bitmap pads the body by however far its halo reaches (`scripts/mythic-ink/export.py`,
 * recorded in `pet.json`), so it is drawn larger than the pet box by that padding: the body keeps
 * `PET_BODY_IN_BOX` of the box and only the soft halo reaches past it.
 */
import type { PetId } from '@game-judge/game-engine/product/rewards';

import petLayout from '@/assets/mythic/pet.json';
import type { DecorationSpec, LayerSampler } from '@/scene/decoration';
import { inkBitmap, inkSetOfPet } from '@/scene/inkCollection';

const LOOP_MS = 4200;
const BOB = 0.06;
/** The pet body's longest side as a share of the pet box. */
const PET_BODY_IN_BOX = 1 / 1.16;
/** The bitmap's side as a share of the pet box. */
const ART_SCALE = PET_BODY_IN_BOX / petLayout.bodyFraction;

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
    overflow: (ART_SCALE - 1) / 2,
    nodes: [
      {
        kind: 'layer',
        durationMs: LOOP_MS,
        sample: bobSampler,
        box: (size) => ({ width: size * ART_SCALE, height: size * ART_SCALE }),
        children: [
          {
            kind: 'image',
            art: (size) => ({ width: size * ART_SCALE, height: size * ART_SCALE, src }),
          },
        ],
      },
    ],
  };
}
