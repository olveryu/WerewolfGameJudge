import './RewardThumbBench.css';

import { SEAT_ANIMATION_IDS, SEAT_FLAIR_IDS } from '@game-judge/game-engine/product/rewards';
import { use, useRef } from 'react';

import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import { resolveResidentDecorations } from '@/scene/residentDecorations';
import { type ThumbTarget, type ThumbTimeline, thumbTimeline } from '@/scene/rewardStillFrame';
import { cacheLoadByKey } from '@/utils/cacheLoad';

/** The wolf-paw default the gacha previews wear (see `RewardPreview`). */
const PREVIEW_USER_ID = 'preview';

function catalogGuard<T extends string>(ids: readonly T[]): (id: string) => id is T {
  const known: ReadonlySet<string> = new Set(ids);
  return (id): id is T => known.has(id);
}

const isFlairId = catalogGuard(SEAT_FLAIR_IDS);
const isEntranceId = catalogGuard(SEAT_ANIMATION_IDS);

/** `?thumb=<kind>:<id>`; an unknown kind or id fails fast with the offending value. */
function parseThumbTarget(value: string): ThumbTarget {
  const separator = value.indexOf(':');
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (separator > 0) {
    if (kind === 'seatFlair' && isFlairId(id)) return { kind, id };
    if (kind === 'seatAnimation' && isEntranceId(id)) return { kind, id };
  }
  throw new Error(`Unknown thumb "${value}"; use <seatFlair|seatAnimation>:<catalog id>`);
}

interface Thumb {
  readonly target: ThumbTarget;
  readonly timeline: ThumbTimeline;
}

/** One parse and timeline per `?thumb` value (`cacheLoadByKey`), a stable promise for `use()`. */
const loadThumb: (value: string) => Promise<Thumb> = cacheLoadByKey((value: string) => {
  const target = parseThumbTarget(value);
  return thumbTimeline(target).then((timeline) => ({ target, timeline }));
});

/**
 * `?thumb=<kind>:<id>&size=<px>`: one gacha reward preview tile (the same `ResidentAvatarTile`
 * the reward previews show), on a transparent page, for `scripts/reward-thumbs/` to bake a
 * still, an entrance's effect layers magnified by the spec's `thumbEffectScale` (or
 * `effectScaleOverride`, a candidate). The tile's box carries `data-thumb-timeline-ms`,
 * `data-thumb-fraction` and `data-thumb-effect-scale`.
 */
export function RewardThumbBench({
  value,
  size,
  effectScaleOverride,
}: {
  value: string;
  size: number;
  effectScaleOverride: number | null;
}) {
  const { target, timeline } = use(loadThumb(value));
  const { timelineMs, fraction } = timeline;
  const effectScale = effectScaleOverride ?? timeline.effectScale;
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
          data-thumb-effect-scale={effectScale}
        >
          <ResidentAvatarTile
            userId={PREVIEW_USER_ID}
            avatarUrl={null}
            residents={residents}
            sceneHostRef={sceneHostRef}
            entranceEffectScale={effectScale}
          />
        </div>
        <ResidentSceneLayer hostRef={sceneHostRef} />
      </div>
    </main>
  );
}
