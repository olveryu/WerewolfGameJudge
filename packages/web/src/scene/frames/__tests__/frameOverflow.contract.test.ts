/**
 * Contract: no avatar frame draws more than `AVATAR_FRAME_OVERFLOW` (8 %) of the avatar side past
 * any edge of the avatar. The stage mounts frames unclipped, so anything past the frame box lands
 * on the neighbouring seats and the name row (the ink collection samples, before their frames
 * were shrunk, reached 20–42 px past a 64 px seat).
 *
 * Every node of every frame is measured where the stage places it, at every sampled moment it is
 * visible: bitmaps by the bounding box of their visible pixels (alpha ≥ `VISIBLE_ALPHA`), SVG by
 * its box (its viewBox clips it), dots, lines and rings by their sampled geometry, vector art by
 * its PixiJS bounds, all through the layer and group transforms around them.
 */
import { FRAME_IDS } from '@game-judge/game-engine/product/rewards';
import { GraphicsContext } from 'pixi.js';
import sharp from 'sharp';

import { bundledAssetPath } from '@/scene/__tests__/bundledAsset';
import {
  AVATAR_FRAME_OVERFLOW,
  type DecorationNode,
  type DecorationSpec,
} from '@/scene/decoration';
import { loadFrameSpec } from '@/scene/frames/registry';
import { inkBitmap } from '@/scene/inkCollection';
import { sampleLoop } from '@/scene/loopGeometry';

/** The frame box measured in: the avatar is 100 px, the box 116 px. */
const BOX = 100 * (1 + 2 * AVATAR_FRAME_OVERFLOW);
const AVATAR_START = 100 * AVATAR_FRAME_OVERFLOW;
const AVATAR_END = AVATAR_START + 100;
/** The faintest ink wash the eye picks up on a seat (10 / 255, as in the sample pipeline). */
const VISIBLE_ALPHA = 10;

interface Point {
  x: number;
  y: number;
}
type Transform = (point: Point) => Point;
interface Extent {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const identity: Transform = (point) => point;

/** Visible-pixel bounding box of a bundled bitmap, as fractions of its width and height. */
const visibleBounds = new Map<string, Promise<Extent>>();
function bitmapVisibleBounds(src: string): Promise<Extent> {
  let bounds = visibleBounds.get(src);
  if (bounds === undefined) {
    bounds = (async () => {
      const { data, info } = await sharp(bundledAssetPath(src))
        .ensureAlpha()
        .extractChannel('alpha')
        .raw()
        .toBuffer({ resolveWithObject: true });
      const extent = { left: info.width, top: info.height, right: 0, bottom: 0 };
      for (let y = 0; y < info.height; y += 1) {
        for (let x = 0; x < info.width; x += 1) {
          if ((data[y * info.width + x] ?? 0) < VISIBLE_ALPHA) continue;
          extent.left = Math.min(extent.left, x);
          extent.top = Math.min(extent.top, y);
          extent.right = Math.max(extent.right, x + 1);
          extent.bottom = Math.max(extent.bottom, y + 1);
        }
      }
      if (extent.right === 0) throw new Error(`${src} has no visible pixel`);
      return {
        left: extent.left / info.width,
        top: extent.top / info.height,
        right: extent.right / info.width,
        bottom: extent.bottom / info.height,
      };
    })();
    visibleBounds.set(src, bounds);
  }
  return bounds;
}

/** Accumulates the extent of drawn rectangles, in frame box pixels. */
class ExtentMeter {
  readonly extent: Extent = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };

  rect(transform: Transform, left: number, top: number, right: number, bottom: number): void {
    for (const corner of [
      { x: left, y: top },
      { x: right, y: top },
      { x: left, y: bottom },
      { x: right, y: bottom },
    ]) {
      const { x, y } = transform(corner);
      this.extent.left = Math.min(this.extent.left, x);
      this.extent.top = Math.min(this.extent.top, y);
      this.extent.right = Math.max(this.extent.right, x);
      this.extent.bottom = Math.max(this.extent.bottom, y);
    }
  }

  vector(transform: Transform, draw: (context: GraphicsContext) => void): void {
    const context = new GraphicsContext();
    draw(context);
    const { minX, minY, maxX, maxY } = context.bounds;
    if (Number.isFinite(minX)) this.rect(transform, minX, minY, maxX, maxY);
    context.destroy();
  }
}

async function measureNode(
  meter: ExtentMeter,
  node: DecorationNode,
  transform: Transform,
): Promise<void> {
  switch (node.kind) {
    case 'dot':
      for (const { cx, cy, r, opacity } of sampleLoop(node.sample, BOX, node.durationMs)) {
        if (opacity > 0) meter.rect(transform, cx - r, cy - r, cx + r, cy + r);
      }
      return;
    case 'line':
      for (const line of sampleLoop(node.sample, BOX, node.durationMs)) {
        if (line.opacity <= 0) continue;
        const half = line.strokeWidth / 2;
        meter.rect(
          transform,
          Math.min(line.x1, line.x2) - half,
          Math.min(line.y1, line.y2) - half,
          Math.max(line.x1, line.x2) + half,
          Math.max(line.y1, line.y2) + half,
        );
      }
      return;
    case 'ring':
      for (const { cx, cy, r, strokeWidth, opacity } of sampleLoop(
        node.sample,
        BOX,
        node.durationMs,
      )) {
        const reach = r + strokeWidth / 2;
        if (opacity > 0) meter.rect(transform, cx - reach, cy - reach, cx + reach, cy + reach);
      }
      return;
    case 'path': {
      const strokeMax = Math.max(
        ...sampleLoop(node.sample, BOX, node.durationMs).map((frame) => frame.strokeWidth),
      );
      meter.vector(transform, (context) => node.art(context, strokeMax, BOX));
      return;
    }
    case 'morph':
      for (let k = 0; k < node.variantCount; k += 1) {
        meter.vector(transform, (context) => node.art(context, k, BOX));
      }
      return;
    case 'dashFlow':
      meter.vector(transform, (context) => node.art(context, 0, BOX));
      return;
    case 'static':
      meter.vector(transform, (context) => node.art(context, BOX));
      return;
    case 'svg': {
      const { width, height } = node.art(BOX);
      meter.rect(transform, 0, 0, width, height);
      return;
    }
    case 'image': {
      const { width, height, src } = node.art(BOX);
      const visible = await bitmapVisibleBounds(src);
      meter.rect(
        transform,
        visible.left * width,
        visible.top * height,
        visible.right * width,
        visible.bottom * height,
      );
      return;
    }
    case 'layer': {
      const box = node.box?.(BOX);
      const pivot = { x: box ? box.width / 2 : 0, y: box ? box.height / 2 : 0 };
      for (const frame of sampleLoop(node.sample, BOX, node.durationMs)) {
        if (frame.opacity <= 0) continue;
        const radians = (frame.rotateDeg * Math.PI) / 180;
        const [cos, sin] = [Math.cos(radians), Math.sin(radians)];
        const placed: Transform = (point) => {
          const x = (point.x - pivot.x) * frame.scaleX;
          const y = (point.y - pivot.y) * frame.scaleY;
          return transform({ x: frame.x + x * cos - y * sin, y: frame.y + x * sin + y * cos });
        };
        if (node.art) meter.vector(placed, (context) => node.art?.(context, BOX));
        for (const child of node.children ?? []) await measureNode(meter, child, placed);
      }
      return;
    }
    case 'group': {
      const place = node.place(BOX);
      const placed: Transform = (point) =>
        transform({
          x: place.left + place.width / 2 + (point.x - place.width / 2) * place.scaleX,
          y: place.top + place.height / 2 + (point.y - place.height / 2) * place.scaleY,
        });
      for (const child of node.children) await measureNode(meter, child, placed);
      return;
    }
  }
}

/** How far the frame reaches past each avatar edge, as a fraction of the avatar side. */
async function frameOverflow(spec: DecorationSpec): Promise<Extent> {
  const meter = new ExtentMeter();
  for (const node of spec.nodes) await measureNode(meter, node, identity);
  const { left, top, right, bottom } = meter.extent;
  return {
    left: (AVATAR_START - left) / 100,
    top: (AVATAR_START - top) / 100,
    right: (right - AVATAR_END) / 100,
    bottom: (bottom - AVATAR_END) / 100,
  };
}

/** Floating-point slack: a frame drawn exactly over the frame box reaches 8 % on the dot. */
const EPSILON = 1e-9;

function expectWithinOverflow(id: string, overflow: Extent): void {
  for (const [edge, reach] of Object.entries(overflow)) {
    expect(reach, `${id} ${edge}`).toBeLessThanOrEqual(AVATAR_FRAME_OVERFLOW + EPSILON);
  }
}

describe('avatar frame overflow', () => {
  it.each([...FRAME_IDS])('%s stays within 8 % of the avatar', async (id) => {
    expectWithinOverflow(id, await frameOverflow(await loadFrameSpec(id)));
  });

  it('rejects a bitmap frame drawn past the frame box', async () => {
    // An ink frame bitmap drawn 1.3× the frame box, centred: its art reaches ~25 % past the avatar.
    const { src } = inkBitmap('moonWolfSire', 'frame');
    const oversized: DecorationSpec = {
      id: 'oversizedFrame',
      anchor: 'avatarFrame',
      nodes: [
        {
          kind: 'group',
          place: (size) => ({
            left: 0,
            top: 0,
            width: size,
            height: size,
            scaleX: 1.3,
            scaleY: 1.3,
          }),
          children: [{ kind: 'image', art: (size) => ({ width: size, height: size, src }) }],
        },
      ],
    };
    const overflow = await frameOverflow(oversized);
    expect(() => expectWithinOverflow('oversizedFrame', overflow)).toThrow(/oversizedFrame/);
  });

  it('rejects a frame whose glow point swings past the box', async () => {
    const outside: DecorationSpec = {
      id: 'strayLight',
      anchor: 'avatarFrame',
      nodes: [
        {
          kind: 'dot',
          durationMs: 1000,
          color: '#FFFFFF',
          sample: (t, size) => ({ cx: size * (1 + t * 0.2), cy: size / 2, r: 2, opacity: 1 }),
        },
      ],
    };
    const overflow = await frameOverflow(outside);
    expect(() => expectWithinOverflow('strayLight', overflow)).toThrow(/strayLight right/);
  });
});
