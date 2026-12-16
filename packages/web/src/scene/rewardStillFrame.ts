/**
 * What a baked reward still is taken from (`scripts/reward-thumbs/`), and the fingerprint the
 * stills' drift gate compares against `assets/reward-thumbs/manifest.json`. Bake-time only: the
 * bench and the gate import it, the app shows the baked files (`rewardStills.ts`).
 */
import type {
  FrameId,
  PetId,
  SEAT_FLAIR_IDS,
  SeatAnimationId,
} from '@game-judge/game-engine/product/rewards';

import type { DecorationNode } from '@/scene/decoration';
import { decorationStillUrl } from '@/scene/decorationStill';
import { ENTRANCE_THUMB_FRACTION, FLAIR_THUMB_FRACTION } from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';
import { recordEntranceLayer } from '@/scene/stageEntrance';
import { cacheLoadByKey } from '@/utils/cacheLoad';

type FlairId = (typeof SEAT_FLAIR_IDS)[number];

/**
 * A reward the stage animates, baked at one frame of its timeline: seat flairs and seat entrances
 * have no static form, so the bake shoots the live preview tile.
 */
export type TimelineThumbTarget =
  { kind: 'seatFlair'; id: FlairId } | { kind: 'seatAnimation'; id: SeatAnimationId };

/**
 * A reward whose spec composes its own static SVG still (`decorationStill.ts`): avatar frames
 * (the frame alone, its opening clear for the avatar a surface lays beneath) and seat pets.
 */
export type SvgThumbTarget = { kind: 'frame'; id: FrameId } | { kind: 'pet'; id: PetId };

/** One reward whose still is baked. */
export type ThumbTarget = TimelineThumbTarget | SvgThumbTarget;

/** Whether the bake takes the still from the spec's SVG composition (not a timeline frame). */
export function isSvgThumbTarget(target: ThumbTarget): target is SvgThumbTarget {
  return target.kind === 'frame' || target.kind === 'pet';
}

/**
 * The side (px) an SVG still is composed at: the baked still's 288 px, so bitmap artwork is
 * picked and drawn at the resolution the file keeps.
 */
const SVG_STILL_SIZE = 288;

const loadFrameStillUrl = cacheLoadByKey(async (id: FrameId) =>
  decorationStillUrl(await loadFrameSpec(id), SVG_STILL_SIZE),
);
const loadPetStillUrl = cacheLoadByKey(async (id: PetId) =>
  decorationStillUrl(await loadPetSpec(id), SVG_STILL_SIZE),
);

/** An SVG still's data URL, composed once per reward (`cacheLoadByKey`), a stable promise for `use`. */
export function loadSvgStillUrl(target: SvgThumbTarget): Promise<string> {
  return target.kind === 'frame' ? loadFrameStillUrl(target.id) : loadPetStillUrl(target.id);
}

/** The bake's tile size (CSS px); the fingerprint poses the avatar at it. */
const THUMB_TILE_SIZE = 64;

export interface ThumbTimeline {
  /** The span a baker samples: an entrance's play time to completion, or a flair's loop. */
  readonly timelineMs: number;
  /** Where in that span the baked still is taken. */
  readonly fraction: number;
  /** How much an entrance's effect layers are magnified in the still (1 for a flair). */
  readonly effectScale: number;
}

/** The longest loop in a decoration: one full cycle of its slowest node. */
function longestLoopMs(nodes: readonly DecorationNode[]): number {
  let longest = 0;
  for (const node of nodes) {
    if ('durationMs' in node) longest = Math.max(longest, node.durationMs);
    if ('children' in node && node.children !== undefined) {
      longest = Math.max(longest, longestLoopMs(node.children));
    }
  }
  return longest;
}

function flairSpec(id: FlairId) {
  const spec = FLAIR_SPECS.get(id);
  if (!spec) throw new Error(`[FAIL-FAST] Missing seat flair spec "${id}"`);
  return spec;
}

export async function thumbTimeline(target: TimelineThumbTarget): Promise<ThumbTimeline> {
  if (target.kind === 'seatAnimation') {
    const spec = await loadEntranceSpec(target.id);
    return {
      timelineMs: spec.completeMs,
      fraction: spec.thumbFraction ?? ENTRANCE_THUMB_FRACTION,
      effectScale: spec.thumbEffectScale ?? 1,
    };
  }
  const spec = flairSpec(target.id);
  return {
    timelineMs: longestLoopMs(spec.nodes),
    fraction: spec.thumbFraction ?? FLAIR_THUMB_FRACTION,
    effectScale: 1,
  };
}

/** 32-bit FNV-1a, hex: a short stable digest for the manifest (not a security hash). */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * What the drift gate pins for a still: where on its timeline it is taken and a digest of the
 * picture there, or, for an SVG still, a digest of the SVG document it is baked from.
 */
type RewardStillFingerprint =
  | { readonly timelineMs: number; readonly fraction: number; readonly frame: string }
  | { readonly svg: string };

/**
 * The still's frame as data: where it is taken, plus a digest of what decides the picture there
 * (an entrance's avatar pose, both effect layers' drawing at that moment and their
 * magnification, a flair's whole node tree; a frame's or pet's SVG document, its bitmaps
 * embedded). Any change to it means the committed still is stale
 * and must be re-baked.
 */
export async function rewardStillFingerprint(target: ThumbTarget): Promise<RewardStillFingerprint> {
  if (isSvgThumbTarget(target)) return { svg: fnv1a(await loadSvgStillUrl(target)) };
  const { timelineMs, fraction, effectScale } = await thumbTimeline(target);
  if (target.kind === 'seatAnimation') {
    const spec = await loadEntranceSpec(target.id);
    const atMs = Math.round(fraction * timelineMs);
    const picture = {
      avatar: spec.avatar(atMs, THUMB_TILE_SIZE),
      beneath: recordEntranceLayer(spec.beneath, atMs, THUMB_TILE_SIZE),
      above: recordEntranceLayer(spec.above, atMs, THUMB_TILE_SIZE),
      // Only a magnified still digests its scale, so unmagnified stills keep their pins.
      ...(effectScale === 1 ? {} : { effectScale }),
    };
    return { timelineMs, fraction, frame: fnv1a(JSON.stringify(picture)) };
  }
  return { timelineMs, fraction, frame: fnv1a(JSON.stringify(flairSpec(target.id).nodes)) };
}
