/**
 * Contract: no mythic ink frame reaches down onto the head of a mythic avatar. Every mythic avatar
 * is framed the same way (`scripts/mythic-ink/cut_avatar.py`): its highest point sits
 * `AVATAR_TOP_MARGIN` below the avatar's top edge, with the head and shoulders centred. A frame
 * ornament over the middle of the top bar therefore lands on whichever avatar wears the frame, so
 * the frame is fixed (ornament shrunk or moved), never the avatar.
 *
 * `scripts/mythic-ink/fit_frame.py` runs the same check when a frame is fitted; this test measures
 * the shipped `frame.webp`, so a hand-edited or stale bitmap fails too. Coordinates are in avatar
 * sides with the avatar centre at 0, the avatar edges at ±0.5 and the bitmap spanning the 8 % frame
 * box (±0.58).
 */
import { FRAME_IDS, getItemRarity } from '@game-judge/game-engine/product/rewards';
import sharp from 'sharp';

import { bundledAssetPath } from '@/scene/__tests__/bundledAsset';
import { AVATAR_FRAME_OVERFLOW } from '@/scene/decoration';
import { inkBitmap, inkSetOfFrame } from '@/scene/inkCollection';

// Mirrors `AVATAR_TOP_MARGIN` (scripts/mythic-ink/sets.py) and `HEAD_HALF_WIDTH` / `HEAD_CLEARANCE`
// (scripts/mythic-ink/fit_frame.py); change them together.
const AVATAR_TOP_MARGIN = 0.12;
/** Only the arc right above the centred head; side hair, horns and props may overlap the bar. */
const HEAD_HALF_WIDTH = 0.08;
/** 2.5 % of the side (about 2 CSS px on a 76–80 px seat avatar) between the frame and the head. */
const HEAD_CLEARANCE = 0.025;
const HEAD_TOP = -0.5 + AVATAR_TOP_MARGIN;
const LIMIT = HEAD_TOP - HEAD_CLEARANCE;
const BOX_HALF = 0.5 + AVATAR_FRAME_OVERFLOW;
/** Same visibility threshold as `fit_frame.py` (alpha > 0.16). */
const VISIBLE_ALPHA = 0.16 * 255;

/** Lowest visible frame pixel over the head, as the bottom edge of its row (avatar sides). */
async function lowestOverHead(src: string): Promise<number> {
  const { data, info } = await sharp(bundledAssetPath(src))
    .ensureAlpha()
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const toCoord = (px: number, size: number) => (px / size) * 2 * BOX_HALF - BOX_HALF;
  let lowest: number | undefined;
  for (let y = 0; y < info.height && toCoord(y, info.height) < 0; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      const centre = toCoord(x + 0.5, info.width);
      if (Math.abs(centre) > HEAD_HALF_WIDTH) continue;
      if ((data[y * info.width + x] ?? 0) > VISIBLE_ALPHA) {
        lowest = toCoord(y + 1, info.height);
        break;
      }
    }
  }
  if (lowest === undefined) throw new Error(`${src} has no frame pixel over the head`);
  return lowest;
}

const MYTHIC_FRAME_IDS = [...FRAME_IDS].filter((id) => getItemRarity(id) === 'mythic');

describe('mythic frame head clearance', () => {
  it('covers every mythic frame', () => {
    expect(MYTHIC_FRAME_IDS).toHaveLength(14);
  });

  it.each(MYTHIC_FRAME_IDS)('%s stays clear of the framed head', async (id) => {
    const { src } = inkBitmap(inkSetOfFrame(id).id, 'frame');
    expect(await lowestOverHead(src), id).toBeLessThanOrEqual(LIMIT);
  });
});
