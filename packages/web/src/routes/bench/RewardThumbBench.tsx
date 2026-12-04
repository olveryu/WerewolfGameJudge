import './RewardThumbBench.css';

import {
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
  type SeatAnimationId,
} from '@game-judge/game-engine/product/rewards';
import { use, useRef } from 'react';

import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import type { DecorationNode } from '@/scene/decoration';
import { ENTRANCE_THUMB_FRACTION, FLAIR_THUMB_FRACTION } from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { resolveResidentDecorations } from '@/scene/residentDecorations';

/** The wolf-paw default the gacha previews wear (see `RewardPreview`). */
const PREVIEW_USER_ID = 'preview';

type FlairId = (typeof SEAT_FLAIR_IDS)[number];

/**
 * One reward whose still is baked: seat flairs and seat entrances are Pixi-only, so the reward
 * card shows a baked picture of them (frames and pets draw their own SVG instead).
 */
export type ThumbTarget =
  { kind: 'seatFlair'; id: FlairId } | { kind: 'seatAnimation'; id: SeatAnimationId };

function catalogGuard<T extends string>(ids: readonly T[]): (id: string) => id is T {
  const known: ReadonlySet<string> = new Set(ids);
  return (id): id is T => known.has(id);
}

const isFlairId = catalogGuard(SEAT_FLAIR_IDS);
const isEntranceId = catalogGuard(SEAT_ANIMATION_IDS);

/** `?thumb=<kind>:<id>`; an unknown kind or id fails fast with the offending value. */
export function parseThumbTarget(value: string): ThumbTarget {
  const separator = value.indexOf(':');
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (separator > 0) {
    if (kind === 'seatFlair' && isFlairId(id)) return { kind, id };
    if (kind === 'seatAnimation' && isEntranceId(id)) return { kind, id };
  }
  throw new Error(`Unknown thumb "${value}"; use <seatFlair|seatAnimation>:<catalog id>`);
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

interface ThumbTimeline {
  /** The span a baker samples: an entrance's play time to completion, or a flair's loop. */
  timelineMs: number;
  /** Where in that span the baked still is taken. */
  fraction: number;
}

async function thumbTimeline(target: ThumbTarget): Promise<ThumbTimeline> {
  if (target.kind === 'seatAnimation') {
    const spec = await loadEntranceSpec(target.id);
    return {
      timelineMs: spec.completeMs,
      fraction: spec.thumbFraction ?? ENTRANCE_THUMB_FRACTION,
    };
  }
  const spec = FLAIR_SPECS.get(target.id);
  if (!spec) throw new Error(`Missing seat flair spec "${target.id}"`);
  return {
    timelineMs: longestLoopMs(spec.nodes),
    fraction: spec.thumbFraction ?? FLAIR_THUMB_FRACTION,
  };
}

const timelineByKey = new Map<string, Promise<ThumbTimeline>>();

function timelineFor(target: ThumbTarget): Promise<ThumbTimeline> {
  const key = `${target.kind}:${target.id}`;
  let timeline = timelineByKey.get(key);
  if (!timeline) {
    timeline = thumbTimeline(target);
    timelineByKey.set(key, timeline);
  }
  return timeline;
}

/**
 * `?thumb=<kind>:<id>&size=<px>`: one gacha reward preview tile (the same `ResidentAvatarTile`
 * the reward previews show), on a transparent page, for `scripts/reward-thumbs/` to bake a
 * still. The tile's box carries `data-thumb-timeline-ms` and `data-thumb-fraction`.
 */
export function RewardThumbBench({ value, size }: { value: string; size: number }) {
  const target = parseThumbTarget(value);
  const { timelineMs, fraction } = use(timelineFor(target));
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const residents = resolveResidentDecorations({
    seatFlair: target.kind === 'seatFlair' ? target.id : undefined,
    seatAnimation: target.kind === 'seatAnimation' ? target.id : undefined,
  });
  return (
    <main className="thumb-bench">
      <div className="thumb-bench-host" style={{ '--thumb-bench-size': `${size}px` }}>
        <div
          className="thumb-bench-box"
          data-testid="reward-thumb"
          data-thumb-timeline-ms={timelineMs}
          data-thumb-fraction={fraction}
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
