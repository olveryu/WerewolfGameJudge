/**
 * A seat entrance on the scene stage: effects redrawn every frame from the spec's pure timeline,
 * the avatar's DOM poses pushed through a callback, and effects "behind" the avatar kept behind
 * it although the canvas lies over the DOM (docs/web-client-rewrite.md §5.3 scheme B): erased
 * under the avatar's rounded box (see `AvatarCoverage`). Entrances stay mounted between plays,
 * idle and without frames.
 */
import { AlphaFilter, Container, Graphics, GraphicsContext, Texture } from 'pixi.js';

import type {
  AvatarCoverage,
  AvatarPose,
  EntranceGeometry,
  EntranceImages,
  EntranceLayer,
  EntranceSpec,
} from '@/scene/entrance';
import { clampOpacity } from '@/scene/loopGeometry';

const DEG_TO_RAD = Math.PI / 180;

/** Stage services an entrance runs on. */
export interface EntranceHost {
  readonly resolution: number;
  /** Starts or stops producing frames for `entrance`. */
  setAnimating(entrance: MountedEntrance, animating: boolean): void;
  unmount(entrance: MountedEntrance): void;
}

export interface EntranceCallbacks {
  /** Applies the avatar copies' poses (back to front) to the DOM; called every frame. */
  applyAvatar(poses: readonly AvatarPose[]): void;
  /** `true` when a play starts, `false` once it reaches the spec's completion time. */
  onActiveChange(active: boolean): void;
}

/** Handle for one mounted entrance. */
export interface EntranceHandle {
  setGeometry(geometry: EntranceGeometry): void;
  /** Plays the entrance from its start. */
  play(): void;
  /** Dims the whole entrance, as the DOM dims a locked picker cell. */
  setOpacity(opacity: number): void;
  destroy(): void;
}

/**
 * Draws one effect layer at `elapsedMs` into `context` and returns its group opacity (1 for a
 * plain art layer); a fully transparent group draws nothing. The stage and the reward stills'
 * drift gate both paint through it.
 */
function paintEntranceLayer(
  layer: EntranceLayer,
  context: GraphicsContext,
  elapsedMs: number,
  size: number,
  images: EntranceImages,
): number {
  if (typeof layer === 'function') {
    layer(context, elapsedMs, size, images);
    return 1;
  }
  const alpha = clampOpacity(layer.groupOpacity(elapsedMs));
  if (alpha > 0) layer.draw(context, elapsedMs, size, images);
  return alpha;
}

/**
 * The lookup over an entrance's decoded `images`; any URL outside them throws (a spec that draws
 * an undeclared bitmap fails on its first frame, not with a silently empty texture).
 */
export function entranceImageLookup(
  specId: string,
  textures: ReadonlyMap<string, Texture>,
): EntranceImages {
  return (src) => {
    const texture = textures.get(src);
    if (texture === undefined) {
      throw new Error(`Seat entrance "${specId}" draws ${src}, which its spec does not declare`);
    }
    return texture;
  };
}

/** One effect layer: a context redrawn per frame, optionally composited as a group. */
class LayerView {
  readonly context = new GraphicsContext();
  readonly view = new Graphics(this.context);
  private readonly filter: AlphaFilter | null;

  constructor(
    private readonly layer: EntranceLayer,
    private readonly images: EntranceImages,
  ) {
    this.filter =
      typeof layer === 'function'
        ? null
        : new AlphaFilter({ alpha: 1, resolution: 'inherit', antialias: 'inherit' });
    if (this.filter) this.view.filters = [this.filter];
  }

  draw(elapsedMs: number, size: number): void {
    const { layer, context, filter } = this;
    context.clear();
    const alpha = paintEntranceLayer(layer, context, elapsedMs, size, this.images);
    this.view.visible = alpha > 0;
    if (filter) filter.alpha = alpha;
  }

  destroy(): void {
    this.filter?.destroy();
    this.view.destroy();
    this.context.destroy();
  }
}

export class MountedEntrance implements EntranceHandle {
  readonly container = new Container();
  private readonly clip = new Graphics();
  private readonly beneath: LayerView | null;
  private readonly above: LayerView | null;
  /** Transformed like the avatar: erases beneath effects under the avatar's box. */
  private readonly cover = new Container();
  private coverShape: Graphics | null = null;
  private coverageKey = '';
  private geometry: EntranceGeometry | null = null;
  private playing = false;
  private completed = true;
  /** Ticker time of the play's first frame. */
  private startMs: number | null = null;

  /**
   * @param images The spec's decoded bitmaps (`SceneStage.prepareEntrance`).
   * @param effectScale Magnifies both effect layers about the square's centre, the avatar and
   *   its cover untouched: 1 in rooms; a reward still's bake passes the spec's
   *   `thumbEffectScale` (see `scripts/reward-thumbs/`).
   */
  constructor(
    private readonly spec: EntranceSpec,
    images: EntranceImages,
    private readonly callbacks: EntranceCallbacks,
    private readonly host: EntranceHost,
    private readonly effectScale: number,
  ) {
    if (!(effectScale > 0)) {
      throw new Error(`Seat entrance "${spec.id}": effect scale ${effectScale} is not positive`);
    }
    this.beneath = spec.beneath ? new LayerView(spec.beneath, images) : null;
    this.above = spec.above ? new LayerView(spec.above, images) : null;
    this.container.addChild(this.clip);
    this.container.mask = this.clip;
    if (this.beneath) this.container.addChild(this.beneath.view, this.cover);
    if (this.above) this.container.addChild(this.above.view);
    this.container.visible = false;
  }

  setGeometry(geometry: EntranceGeometry): void {
    this.geometry = geometry;
    const { resolution } = this.host;
    this.container.position.set(
      Math.round(geometry.x * resolution) / resolution,
      Math.round(geometry.y * resolution) / resolution,
    );
    const radius = this.spec.clip === 'rounded' ? geometry.cornerRadius : 0;
    this.clip.clear().roundRect(0, 0, geometry.size, geometry.size, radius).fill(0xffffff);
    const offset = (geometry.size * (1 - this.effectScale)) / 2;
    for (const layer of [this.beneath, this.above]) {
      layer?.view.scale.set(this.effectScale);
      layer?.view.position.set(offset, offset);
    }
    if (this.beneath) this.setCoverage(geometry.coverage);
  }

  play(): void {
    this.playing = true;
    this.completed = false;
    this.startMs = null;
    this.callbacks.onActiveChange(true);
    this.host.setAnimating(this, true);
  }

  update(timeMs: number): void {
    const { geometry, spec } = this;
    if (!this.playing || geometry === null) return;
    this.startMs ??= timeMs;
    const elapsedMs = timeMs - this.startMs;
    if (!this.completed && elapsedMs >= spec.completeMs) {
      this.completed = true;
      this.callbacks.onActiveChange(false);
    }
    const settled = this.completed && elapsedMs >= spec.settleMs;
    this.render(elapsedMs, geometry);
    if (settled) {
      this.playing = false;
      this.host.setAnimating(this, false);
    }
  }

  setOpacity(opacity: number): void {
    this.container.alpha = clampOpacity(opacity);
  }

  destroy(): void {
    this.host.unmount(this);
    this.beneath?.destroy();
    this.above?.destroy();
    this.container.destroy({ children: true });
  }

  private render(elapsedMs: number, geometry: EntranceGeometry): void {
    const { size } = geometry;
    const poses = this.spec.avatar(elapsedMs, size);
    const avatar = poses.at(-1);
    if (!avatar) {
      throw new Error(`Seat entrance "${this.spec.id}" posed no avatar`);
    }
    this.beneath?.draw(elapsedMs, size);
    this.above?.draw(elapsedMs, size);
    if (this.beneath) this.placeCover(avatar, geometry);
    this.cover.visible = this.beneath !== null;
    this.container.visible = true;
    this.callbacks.applyAvatar(poses);
  }

  private placeCover(avatar: AvatarPose, geometry: EntranceGeometry): void {
    const { cover } = this;
    cover.pivot.set(geometry.pivotX, geometry.pivotY);
    cover.position.set(geometry.pivotX + avatar.translateX, geometry.pivotY + avatar.translateY);
    cover.rotation = avatar.rotateDeg * DEG_TO_RAD;
    cover.scale.set(avatar.scale * Math.cos(avatar.rotateYDeg * DEG_TO_RAD), avatar.scale);
    cover.alpha = clampOpacity(avatar.opacity);
  }

  private setCoverage(coverage: AvatarCoverage): void {
    const key = JSON.stringify(coverage);
    if (key === this.coverageKey) return;
    this.coverageKey = key;
    this.coverShape?.destroy();
    const box = new Graphics()
      .roundRect(coverage.x, coverage.y, coverage.width, coverage.height, coverage.radius)
      .fill(0xffffff);
    box.blendMode = 'erase';
    this.coverShape = box;
    this.cover.addChild(box);
  }
}

/** Keys that number objects in creation order: they change with test order, not the picture. */
const UNSTABLE_KEYS = new Set(['uid', '_uid', 'id', '_resourceId', 'destroyed']);

/**
 * A graphics context's recorded instructions as plain data: numbers rounded (float noise must
 * not churn the digest), textures and GPU-side objects dropped (a still draws flat colour), and
 * shared references written once.
 */
function plainData(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'number') return Math.round(value * 1000) / 1000;
  if (typeof value === 'string' || typeof value === 'boolean' || value === null) return value;
  if (typeof value !== 'object') return null;
  if (seen.has(value)) return '#';
  seen.add(value);
  if (Array.isArray(value)) return value.map((item: unknown) => plainData(item, seen));
  if (value instanceof Texture) return 'texture';
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !UNSTABLE_KEYS.has(key))
      .map(([key, item]) => [key, plainData(item, seen)]),
  );
}

/**
 * An effect layer's picture at `atMs` as data: the graphics instructions it records (and, for a
 * group, its opacity), read without a renderer. The reward stills' drift gate digests it.
 */
export function recordEntranceLayer(
  layer: EntranceLayer | undefined,
  atMs: number,
  size: number,
): unknown {
  if (layer === undefined) return null;
  const context = new GraphicsContext();
  // A still's digest pins where bitmaps are drawn, not their pixels (`plainData` drops textures).
  const picture = {
    opacity: paintEntranceLayer(layer, context, atMs, size, () => Texture.WHITE),
    instructions: plainData(context.instructions, new WeakSet()),
  };
  context.destroy();
  return picture;
}
