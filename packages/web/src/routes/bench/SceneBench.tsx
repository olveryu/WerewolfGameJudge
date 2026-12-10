import './SceneBench.css';

import { FRAME_IDS, type FrameId } from '@game-judge/game-engine/product/rewards';
import { type RefObject, Suspense, use, useRef } from 'react';
import { useSearchParams } from 'react-router';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import { RoomSeatBoard } from '@/features/room/components/RoomSeatBoard';
import type { RoomSeatViewModel } from '@/features/room/model/RoomSeatDataSource';
import type { RoomSeatBoardModel } from '@/features/room/model/RoomShellModel';
import type { DecorationSpec } from '@/scene/decoration';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { loadFrameSpec } from '@/scene/frames/registry';
import { SceneCanvas } from '@/scene/SceneCanvas';
import { SeatDecoration } from '@/scene/SeatDecoration';
import type { SceneFrameRate } from '@/scene/stage';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { cacheLoadByKey } from '@/utils/cacheLoad';

import { RewardThumbBench } from './RewardThumbBench';

const SEAT_COUNT = 12;
const DEFAULT_FLAIRS = 'fireRing,goldenShine,snowfall';
const NOTHING_SUSPENDED: ReadonlySet<DecorationSpec> = new Set();

function flairSpec(id: string): DecorationSpec {
  const spec = [...FLAIR_SPECS.values()].find((candidate) => candidate.id === id);
  if (!spec) {
    throw new Error(`Unknown flair "${id}"`);
  }
  return spec;
}

const FRAME_ID_SET: ReadonlySet<string> = new Set(FRAME_IDS);

function isFrameId(id: string): id is FrameId {
  return FRAME_ID_SET.has(id);
}

function frameSpec(id: string): Promise<DecorationSpec> {
  if (!isFrameId(id)) {
    throw new Error(`Unknown frame "${id}"`);
  }
  return loadFrameSpec(id);
}

/**
 * `?frames=a,b` and `?flairs=c,d` pick the decorations; seats cycle through each list (seat 1
 * the first, …), frame under flair. Without either, seats show the default flairs.
 */
async function parseSeatDecorations(
  flairs: string | null,
  frames: string | null,
): Promise<readonly (readonly DecorationSpec[])[]> {
  const flairIds = flairs ?? (frames === null ? DEFAULT_FLAIRS : null);
  const flairSpecs = flairIds === null ? [] : flairIds.split(',').map(flairSpec);
  const frameSpecs = frames === null ? [] : await Promise.all(frames.split(',').map(frameSpec));
  return Array.from({ length: SEAT_COUNT }, (_, seat) =>
    [frameSpecs[seat % frameSpecs.length], flairSpecs[seat % flairSpecs.length]].filter(
      (spec) => spec !== undefined,
    ),
  );
}

const DECORATION_PARAMS = ['flairs', 'frames'] as const;

/** The decoration params of `searchParams` alone, so another param does not parse them again. */
function decorationQuery(searchParams: URLSearchParams): string {
  const query = new URLSearchParams();
  for (const name of DECORATION_PARAMS) {
    const value = searchParams.get(name);
    if (value !== null) query.set(name, value);
  }
  return query.toString();
}

/**
 * Parsed once per decoration query (`cacheLoadByKey`), so the seats' decoration effects stay
 * mounted across renders.
 */
const seatDecorationsFor: (query: string) => Promise<readonly (readonly DecorationSpec[])[]> =
  cacheLoadByKey((query: string) => {
    const params = new URLSearchParams(query);
    return parseSeatDecorations(params.get('flairs'), params.get('frames'));
  });

/** `&size=<px>` of a `?thumb` tile: a whole number of CSS px, 48 by default. */
function parseThumbSize(value: string | null): number {
  if (value === null) return 48;
  const size = Number(value);
  if (!Number.isInteger(size) || size <= 0) {
    throw new Error(`Unsupported thumb size "${value}"; use a positive whole number of px`);
  }
  return size;
}

/**
 * `&effectScale=<n>` of a `?thumb` tile: a candidate magnification of an entrance's effect
 * layers, overriding the spec's `thumbEffectScale`; absent = the spec's own.
 */
function parseEffectScale(value: string | null): number | null {
  if (value === null) return null;
  const scale = Number(value);
  if (!(scale > 0)) {
    throw new Error(`Unsupported effectScale "${value}"; use a positive number`);
  }
  return scale;
}

function parseFrameRate(value: string | null): SceneFrameRate {
  if (value === null || value === '60') return 60;
  if (value === '30') return 30;
  throw new Error(`Unsupported fps "${value}"; use 60 or 30`);
}

interface BenchSeatProps {
  seat: number;
  seatDecorations: Promise<readonly (readonly DecorationSpec[])[]>;
  hostRef: RefObject<HTMLDivElement | null>;
  animate: boolean;
}

function BenchSeatDecoration({
  seat,
  seatDecorations,
  tileRef,
  hostRef,
}: Omit<BenchSeatProps, 'animate'> & { tileRef: RefObject<HTMLDivElement | null> }) {
  const decorations = use(seatDecorations)[seat - 1];
  if (!decorations) {
    throw new Error(`Bench seat ${seat} has no decorations`);
  }
  return (
    <SeatDecoration
      decorations={decorations}
      suspended={NOTHING_SUSPENDED}
      tileRef={tileRef}
      hostRef={hostRef}
      opacity={1}
    />
  );
}

function BenchSeat({ seat, seatDecorations, hostRef, animate }: BenchSeatProps) {
  const tileRef = useRef<HTMLDivElement>(null);
  return (
    <li className="bench-seat">
      <div ref={tileRef} className="bench-tile">
        {seat}
      </div>
      <span className="bench-name">{`玩家 ${seat}`}</span>
      {animate && (
        <Suspense fallback={null}>
          <BenchSeatDecoration
            seat={seat}
            seatDecorations={seatDecorations}
            tileRef={tileRef}
            hostRef={hostRef}
          />
        </Suspense>
      )}
    </li>
  );
}

/**
 * One real room seat (`?board`) wearing the cosmetics named by `frame`, `flair`, `pet` (a reveal
 * effect id) and `entrance`, for side-by-side checks against the previous client's seat tile.
 */
function BenchSeatBoard({ searchParams }: { searchParams: URLSearchParams }) {
  // A room seat board reads its room's key group (RoomShell provides it); the bench's stays idle.
  const keys = useKeyGroup('场景台');
  const seat: RoomSeatViewModel = {
    seat: 0,
    player: {
      occupant: { kind: 'human', userId: 'baseline-seat' },
      displayName: '月下狼人',
      avatarFrame: searchParams.get('frame') ?? undefined,
      seatFlair: searchParams.get('flair') ?? undefined,
      seatPetId: searchParams.get('pet') ?? undefined,
      seatAnimation: searchParams.get('entrance') ?? undefined,
      isAnonymous: false,
    },
    isSelf: false,
    highlight: 'none',
    secondaryLabel: null,
    showReadyBadge: false,
    statusBadge: null,
    indicators: null,
    isStatusEmphasized: false,
    showLevel: false,
    decorationsEnabled: true,
  };
  const model: RoomSeatBoardModel = {
    source: { count: 1, revision: 1, getSeat: () => seat },
    visuallyDisabled: false,
    onSeatPress: () => {},
    onBotSeatLongPress: null,
  };
  return (
    <main className="bench-page">
      <KeyGroupProvider group={keys}>
        <Suspense fallback={null}>
          <RoomSeatBoard model={model} />
        </Suspense>
      </KeyGroupProvider>
    </main>
  );
}

/**
 * Scene-layer benchmark: a 12-seat board with DOM seats and PixiJS decorations, used by
 * `scripts/scene-bench.mjs` and for side-by-side checks on devices. `?fps=30` caps the stage;
 * `?frames=id1,id2` and `?flairs=id3,id4` pick the decorations; `?board` shows one real room
 * seat instead (see `BenchSeatBoard`); `?thumb=<kind>:<id>&size=<px>[&effectScale=<n>]` shows
 * one reward preview tile to bake (see `RewardThumbBench`).
 */
export function SceneBench() {
  const [searchParams] = useSearchParams();
  const thumb = searchParams.get('thumb');
  if (thumb !== null) {
    return (
      <Suspense fallback={null}>
        <RewardThumbBench
          value={thumb}
          size={parseThumbSize(searchParams.get('size'))}
          effectScaleOverride={parseEffectScale(searchParams.get('effectScale'))}
        />
      </Suspense>
    );
  }
  if (searchParams.has('board')) return <BenchSeatBoard searchParams={searchParams} />;
  return <SceneBenchBoard searchParams={searchParams} />;
}

function SceneBenchBoard({ searchParams }: { searchParams: URLSearchParams }) {
  const frameRate = parseFrameRate(searchParams.get('fps'));
  const seatDecorations = seatDecorationsFor(decorationQuery(searchParams));
  const prefersReducedMotion = usePrefersReducedMotion();
  const hostRef = useRef<HTMLDivElement>(null);

  return (
    <main className="bench-page">
      <h1>场景层基准</h1>
      <div ref={hostRef} className="bench-board">
        <ol className="bench-grid">
          {Array.from({ length: SEAT_COUNT }, (_, index) => (
            <BenchSeat
              key={index + 1}
              seat={index + 1}
              seatDecorations={seatDecorations}
              hostRef={hostRef}
              animate={!prefersReducedMotion}
            />
          ))}
        </ol>
        <Suspense fallback={null}>
          <SceneCanvas hostRef={hostRef} frameRate={frameRate} />
        </Suspense>
      </div>
    </main>
  );
}
