/**
 * Where a baked reward still is taken (`scripts/reward-thumbs/`), and the fingerprint of that
 * frame the stills' drift gate compares against `assets/reward-thumbs/manifest.json`.
 */
import type { SEAT_FLAIR_IDS, SeatAnimationId } from '@game-judge/game-engine/product/rewards';

import type { DecorationNode } from '@/scene/decoration';
import { ENTRANCE_THUMB_FRACTION, FLAIR_THUMB_FRACTION } from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { recordEntranceLayer } from '@/scene/stageEntrance';

type FlairId = (typeof SEAT_FLAIR_IDS)[number];

/**
 * One reward whose still is baked: seat flairs and seat entrances are Pixi-only, so the reward
 * card shows a baked picture of them (frames and pets draw their own SVG instead).
 */
export type ThumbTarget =
  { kind: 'seatFlair'; id: FlairId } | { kind: 'seatAnimation'; id: SeatAnimationId };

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

export async function thumbTimeline(target: ThumbTarget): Promise<ThumbTimeline> {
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

/** What the drift gate pins for a still: where it is taken and a digest of the picture there. */
interface RewardStillFingerprint {
  readonly timelineMs: number;
  readonly fraction: number;
  readonly frame: string;
}

/**
 * The still's frame as data: where it is taken, plus a digest of what decides the picture there
 * (an entrance's avatar pose, both effect layers' drawing at that moment and their
 * magnification, a flair's whole node tree). Any change to it means the committed still is stale
 * and must be re-baked.
 */
export async function rewardStillFingerprint(target: ThumbTarget): Promise<RewardStillFingerprint> {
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
