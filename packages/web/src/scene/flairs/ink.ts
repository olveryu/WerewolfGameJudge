/**
 * Ink collection flairs (`scene/inkCollection.ts`): the set's painted ornament across the seat's
 * lower edge, as approved on the sample sheets — at most 1.1 seats wide and 0.32 seats tall, its
 * bottom 2 % below the seat.
 */
import type { FlairId } from '@game-judge/game-engine/product/rewards';

import type { BoxSize } from '@/scene/decoration';
import { inkBitmap, inkSetOfFlair } from '@/scene/inkCollection';

import type { FlairSpec } from './flairSpec';

const MAX_WIDTH = 1.1;
const MAX_HEIGHT = 0.32;
const BOTTOM = 1.02;

export function inkFlair(id: FlairId): FlairSpec {
  const { src, aspect } = inkBitmap(inkSetOfFlair(id).id, 'flair');
  const box = (size: number): BoxSize => {
    const width = Math.min(MAX_WIDTH, MAX_HEIGHT / aspect) * size;
    return { width, height: width * aspect };
  };
  return {
    id,
    nodes: [
      {
        kind: 'group',
        place: (size) => {
          const { width, height } = box(size);
          return {
            left: (size - width) / 2,
            top: size * BOTTOM - height,
            width,
            height,
            scaleX: 1,
            scaleY: 1,
          };
        },
        children: [{ kind: 'image', art: (size) => ({ ...box(size), src }) }],
      },
    ],
  };
}
