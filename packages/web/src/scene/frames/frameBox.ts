/**
 * Avatar frame geometry: every frame is authored in the viewBox `-8 -8 116 116`, as in the
 * previous client, where the framed avatar occupies 0–100 and artwork may overflow 8 units on
 * each side. A frame decoration uses the `avatarFrame` anchor, so its `size` is the
 * whole viewBox box and the previous client's loop samplers port verbatim.
 */
import { AVATAR_CORNER_RATIO } from '@/config/avatarShape';

/** Side of the framed avatar in viewBox units. */
const FRAME_AVATAR_SIDE = 100;
const FRAME_VIEWBOX_PAD = 8;
export const FRAME_VIEWBOX_SIZE = FRAME_AVATAR_SIDE + FRAME_VIEWBOX_PAD * 2;
export const FRAME_VIEWBOX = [
  -FRAME_VIEWBOX_PAD,
  -FRAME_VIEWBOX_PAD,
  FRAME_VIEWBOX_SIZE,
  FRAME_VIEWBOX_SIZE,
] as const;

/** Converts a viewBox coordinate to a pixel offset inside a frame box of `size` px. */
export function frameUnitsToPx(units: number, size: number): number {
  return ((units + FRAME_VIEWBOX_PAD) * size) / FRAME_VIEWBOX_SIZE;
}

/**
 * The framed avatar's corner radius in viewBox units: `Avatar`'s own corner, so the frame follows
 * the avatar at every size.
 */
export const FRAME_AVATAR_RX = AVATAR_CORNER_RATIO * FRAME_AVATAR_SIDE;
