import './RewardThumbBench.css';

import {
  FRAME_IDS,
  PET_IDS,
  SEAT_ANIMATION_IDS,
  SEAT_FLAIR_IDS,
} from '@game-judge/game-engine/product/rewards';
import { use, useRef } from 'react';

import {
  ResidentAvatarTile,
  ResidentSceneLayer,
} from '@/features/product/components/ResidentPreview';
import { PREVIEW_STILL_AVATAR } from '@/features/product/components/RewardStill';
import { BAKED_STILL_BLEED } from '@/features/product/stills/rewardStills';
import { resolveResidentDecorations } from '@/scene/residentDecorations';
import {
  isSvgThumbTarget,
  loadSvgStillUrl,
  type SvgThumbTarget,
  type ThumbTarget,
  type ThumbTimeline,
  thumbTimeline,
  type TimelineThumbTarget,
} from '@/scene/rewardStillFrame';
import { cacheLoadByKey } from '@/utils/cacheLoad';

function catalogGuard<T extends string>(ids: readonly T[]): (id: string) => id is T {
  const known: ReadonlySet<string> = new Set(ids);
  return (id): id is T => known.has(id);
}

const isFrameId = catalogGuard(FRAME_IDS);
const isFlairId = catalogGuard(SEAT_FLAIR_IDS);
const isEntranceId = catalogGuard(SEAT_ANIMATION_IDS);
const isPetId = catalogGuard(PET_IDS);

/** `?thumb=<kind>:<id>`; an unknown kind or id fails fast with the offending value. */
function parseThumbTarget(value: string): ThumbTarget {
  const separator = value.indexOf(':');
  const kind = value.slice(0, separator);
  const id = value.slice(separator + 1);
  if (separator > 0) {
    if (kind === 'seatFlair' && isFlairId(id)) return { kind, id };
    if (kind === 'seatAnimation' && isEntranceId(id)) return { kind, id };
    if (kind === 'frame' && isFrameId(id)) return { kind, id };
    if (kind === 'pet' && isPetId(id)) return { kind, id };
  }
  throw new Error(`Unknown thumb "${value}"; use <frame|seatFlair|seatAnimation|pet>:<catalog id>`);
}

type FlairTarget = Extract<TimelineThumbTarget, { kind: 'seatFlair' }>;
type EntranceTarget = Extract<TimelineThumbTarget, { kind: 'seatAnimation' }>;

/** One timeline per reward (`cacheLoadByKey`), a stable promise for `use()`. */
const loadFlairTimeline = cacheLoadByKey((id: FlairTarget['id']) =>
  thumbTimeline({ kind: 'seatFlair', id }),
);
const loadEntranceTimeline = cacheLoadByKey((id: EntranceTarget['id']) =>
  thumbTimeline({ kind: 'seatAnimation', id }),
);

function loadTimeline(target: TimelineThumbTarget): Promise<ThumbTimeline> {
  return target.kind === 'seatFlair'
    ? loadFlairTimeline(target.id)
    : loadEntranceTimeline(target.id);
}

/**
 * A frame's or pet's SVG still on the transparent page, filling the shot: the frame box (its
 * opening clear) or the pet's artwork, which `RewardStill` lays the baked file over exactly. The
 * shot is as large as a timeline still's (the tile plus `BAKED_STILL_BLEED` each side), so every
 * baked file has one size. The image carries `data-thumb-svg` for the baker to wait on.
 */
function SvgThumbBench({ target, size }: { target: SvgThumbTarget; size: number }) {
  const url = use(loadSvgStillUrl(target));
  return (
    <main className="thumb-bench">
      <div
        className="thumb-bench-host"
        style={{
          '--thumb-bench-size': `${size * (1 + 2 * BAKED_STILL_BLEED)}px`,
          '--thumb-bench-bleed': '0',
        }}
      >
        <div className="thumb-bench-box" data-testid="reward-thumb">
          <img
            crossOrigin="anonymous"
            className="thumb-bench-svg"
            src={url}
            alt=""
            data-thumb-svg=""
          />
        </div>
      </div>
    </main>
  );
}

interface RewardThumbBenchProps {
  value: string;
  size: number;
  effectScaleOverride: number | null;
}

/**
 * `?thumb=<kind>:<id>&size=<px>`: one reward still to bake (`scripts/reward-thumbs/`), on a
 * transparent page. A seat flair or entrance is the live preview tile (`ResidentAvatarTile`) with
 * `BAKED_STILL_BLEED` of room each side; a frame or pet is its spec's SVG still filling a shot of
 * that size.
 */
export function RewardThumbBench({ value, size, effectScaleOverride }: RewardThumbBenchProps) {
  const target: ThumbTarget = parseThumbTarget(value);
  if (isSvgThumbTarget(target)) return <SvgThumbBench target={target} size={size} />;
  return (
    <TimelineThumbBench target={target} size={size} effectScaleOverride={effectScaleOverride} />
  );
}

/**
 * The live preview tile at the bake's clock, an entrance's effect layers magnified by the spec's
 * `thumbEffectScale` (or `effectScaleOverride`, a candidate). The tile's box carries
 * `data-thumb-timeline-ms`, `data-thumb-fraction` and `data-thumb-effect-scale`.
 */
function TimelineThumbBench({
  target,
  size,
  effectScaleOverride,
}: Omit<RewardThumbBenchProps, 'value'> & { target: TimelineThumbTarget }) {
  const timeline = use(loadTimeline(target));
  const { timelineMs, fraction } = timeline;
  const effectScale = effectScaleOverride ?? timeline.effectScale;
  const sceneHostRef = useRef<HTMLDivElement>(null);
  const residents = resolveResidentDecorations({
    seatFlair: target.kind === 'seatFlair' ? target.id : undefined,
    seatAnimation: target.kind === 'seatAnimation' ? target.id : undefined,
  });
  return (
    <main className="thumb-bench">
      <div
        className="thumb-bench-host"
        style={{
          '--thumb-bench-size': `${size}px`,
          '--thumb-bench-bleed': String(BAKED_STILL_BLEED),
        }}
      >
        <div
          className="thumb-bench-box"
          data-testid="reward-thumb"
          data-thumb-timeline-ms={timelineMs}
          data-thumb-fraction={fraction}
          data-thumb-effect-scale={effectScale}
        >
          <ResidentAvatarTile
            userId={PREVIEW_STILL_AVATAR.userId}
            avatarUrl={PREVIEW_STILL_AVATAR.avatarUrl}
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
