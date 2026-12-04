import './RewardThumbBench.css';

import {
  FRAME_IDS,
  type FrameId,
  ROLE_REVEAL_EFFECT_IDS,
  type RoleRevealEffectId,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
  type SeatAnimationId,
} from '@game-judge/game-engine/product/rewards';
import { use, useRef } from 'react';

import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import type { DecorationNode, DecorationSpec } from '@/scene/decoration';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';
import { resolveResidentDecorations } from '@/scene/residentDecorations';

/** The wolf-paw default the gacha previews wear (see `RewardPreview`). */
const PREVIEW_USER_ID = 'preview';

type FlairId = (typeof SEAT_FLAIR_IDS)[number];

/** One reward a baker can shoot, its id narrowed to its catalog. */
export type ThumbTarget =
  | { kind: 'frame'; id: FrameId }
  | { kind: 'seatFlair'; id: FlairId }
  | { kind: 'roleRevealEffect'; id: RoleRevealEffectId }
  | { kind: 'seatAnimation'; id: SeatAnimationId };

function catalogGuard<T extends string>(ids: readonly T[]): (id: string) => id is T {
  const known: ReadonlySet<string> = new Set(ids);
  return (id): id is T => known.has(id);
}

const isFrameId = catalogGuard(FRAME_IDS);
const isFlairId = catalogGuard(SEAT_FLAIR_IDS);
const isPetId = catalogGuard(ROLE_REVEAL_EFFECT_IDS);
const isEntranceId = catalogGuard(SEAT_ANIMATION_IDS);

/** `?thumb=<kind>:<id>`; an unknown kind or id fails fast with the offending value. */
export function parseThumbTarget(value: string): ThumbTarget {
  const separator = value.indexOf(':');
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (separator > 0) {
    if (kind === 'frame' && isFrameId(id)) return { kind, id };
    if (kind === 'seatFlair' && isFlairId(id)) return { kind, id };
    if (kind === 'roleRevealEffect' && isPetId(id)) return { kind, id };
    if (kind === 'seatAnimation' && isEntranceId(id)) return { kind, id };
  }
  throw new Error(
    `Unknown thumb "${value}"; use <frame|seatFlair|roleRevealEffect|seatAnimation>:<catalog id>`,
  );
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

function flairSpec(id: FlairId): DecorationSpec {
  const spec = FLAIR_SPECS.get(id);
  if (!spec) throw new Error(`Missing seat flair spec "${id}"`);
  return spec;
}

/**
 * The timeline a baker samples: an entrance's play time up to completion, or a decoration's
 * longest loop (0 for a still one).
 */
async function timelineMs(target: ThumbTarget): Promise<number> {
  switch (target.kind) {
    case 'seatAnimation':
      return (await loadEntranceSpec(target.id)).completeMs;
    case 'frame':
      return longestLoopMs((await loadFrameSpec(target.id)).nodes);
    case 'roleRevealEffect':
      return longestLoopMs((await loadPetSpec(target.id)).nodes);
    case 'seatFlair':
      return longestLoopMs(flairSpec(target.id).nodes);
  }
}

const timelineByKey = new Map<string, Promise<number>>();

function timelineFor(target: ThumbTarget): Promise<number> {
  const key = `${target.kind}:${target.id}`;
  let timeline = timelineByKey.get(key);
  if (!timeline) {
    timeline = timelineMs(target);
    timelineByKey.set(key, timeline);
  }
  return timeline;
}

/**
 * `?thumb=<kind>:<id>&size=<px>`: one gacha reward preview tile (the same `ResidentAvatarTile`
 * the draw results show), on a transparent page, for `scripts/reward-thumbs/` to bake a still.
 * The tile's box carries `data-thumb-timeline-ms`, the span a baker samples frames from.
 */
export function RewardThumbBench({ value, size }: { value: string; size: number }) {
  const target = parseThumbTarget(value);
  const timeline = use(timelineFor(target));
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const residents = resolveResidentDecorations({
    avatarFrame: target.kind === 'frame' ? target.id : undefined,
    seatFlair: target.kind === 'seatFlair' ? target.id : undefined,
    seatPetId: target.kind === 'roleRevealEffect' ? target.id : undefined,
    seatAnimation: target.kind === 'seatAnimation' ? target.id : undefined,
  });
  return (
    <main className="thumb-bench">
      <div className="thumb-bench-host">
        <div
          className="thumb-bench-box"
          data-testid="reward-thumb"
          data-thumb-timeline-ms={timeline}
          style={{ '--thumb-size': `${size}px` }}
        >
          <ResidentAvatarTile
            userId={PREVIEW_USER_ID}
            avatarUrl={null}
            residents={residents}
            sceneHostRef={sceneHostRef}
          />
        </div>
        <ResidentSceneLayer hostRef={sceneHostRef} />
      </div>
    </main>
  );
}
