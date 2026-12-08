/**
 * Scene layer of the room seat board. Code is available at start-up; decorations and the WebGL
 * application are instantiated only when a visible scene needs them.
 */
import { Component, type ErrorInfo, type ReactNode, type RefObject, use, useState } from 'react';

import type { DecorationSpec } from '@/scene/decoration';
import type { EntranceSpec } from '@/scene/entrance';
import { loadEntranceSpec } from '@/scene/entrances/registry';
import { FLAIR_SPECS } from '@/scene/flairs/registry';
import { loadFrameSpec } from '@/scene/frames/registry';
import { loadPetSpec } from '@/scene/pets/registry';
import type { ResidentDecorations } from '@/scene/residentDecorations';
import { SceneCanvas } from '@/scene/SceneCanvas';
import { SeatDecoration } from '@/scene/SeatDecoration';
import { SeatEntrance } from '@/scene/SeatEntrance';
import type { SceneFrameRate } from '@/scene/stage';
import { log } from '@/utils/logger';

const sceneLog = log.extend('Scene');

interface ResidentSpecs {
  readonly entrance: EntranceSpec | null;
  /** Back to front: frame, flair, pet (the previous seat tile's order). */
  readonly decorations: readonly DecorationSpec[];
  /** Flair and pet, which the previous tile hid while its entrance played. */
  readonly hiddenDuringEntrance: ReadonlySet<DecorationSpec>;
}

const NOTHING_HIDDEN: ReadonlySet<DecorationSpec> = new Set();

const specsByResidents = new WeakMap<ResidentDecorations, Promise<ResidentSpecs>>();

function loadOptional<Id, Spec>(id: Id | null, load: (id: Id) => Promise<Spec>) {
  return id === null ? Promise.resolve(null) : load(id);
}

/** One promise per residents object, so the seat's effects stay mounted. */
function residentSpecs(residents: ResidentDecorations): Promise<ResidentSpecs> {
  let specs = specsByResidents.get(residents);
  if (!specs) {
    const { frameId, flairId, petId, entranceId } = residents;
    const flair = flairId === null ? null : FLAIR_SPECS.get(flairId);
    if (flair === undefined) {
      throw new Error(`Missing seat flair spec for "${flairId}"`);
    }
    specs = Promise.all([
      loadOptional(frameId, loadFrameSpec),
      loadOptional(petId, loadPetSpec),
      loadOptional(entranceId, loadEntranceSpec),
    ]).then(([frame, pet, entrance]) => ({
      entrance,
      decorations: [frame, flair, pet].filter((spec) => spec !== null),
      hiddenDuringEntrance: new Set([flair, pet].filter((spec) => spec !== null)),
    }));
    specsByResidents.set(residents, specs);
  }
  return specs;
}

/**
 * Isolates a seat entrance, the one scene layer that may fail without failing the room: when its
 * bitmaps cannot be decoded (after `decodeBundledImage`'s retries), the seat shows no entrance
 * and the board renders on. WebGL stays required: a scene stage that cannot be created still
 * fails the room through `SceneCanvas` and `SeatDecoration`. React's root `onCaughtError`
 * (`main.tsx`) reports the caught error to Sentry with its component stack; the log here adds
 * which entrance failed. Keyed by the entrance id, so another entrance mounts anew.
 */
class SeatEntranceBoundary extends Component<
  { readonly entranceId: string; readonly onFailure: () => void; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    sceneLog.error(
      'Seat entrance failed; the seat shows no entrance',
      { entranceId: this.props.entranceId, componentStack: info.componentStack },
      error,
    );
    this.props.onFailure();
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** The board's scene canvas. */
export function RoomSeatSceneCanvas({
  hostRef,
  frameRate,
}: {
  readonly hostRef: RefObject<HTMLElement | null>;
  readonly frameRate: SceneFrameRate;
}) {
  return <SceneCanvas hostRef={hostRef} frameRate={frameRate} />;
}

/**
 * One seat's entrance and resident decorations, aligned with its tile. The entrance plays when
 * the seat mounts and replays after each pause; flair and pet hide while it plays, and show
 * when it failed (`SeatEntranceBoundary`). `opacity`
 * dims the stage-drawn effects with a dimmed (locked) picker cell; `entranceEffectScale`
 * magnifies the entrance's effect layers for a reward still's bake
 * (`ROOM_ENTRANCE_EFFECT_SCALE` everywhere else).
 */
export function RoomSeatResidents({
  residents,
  tileRef,
  hostRef,
  avatarRef,
  ghostHostRef,
  opacity = 1,
  entranceEffectScale,
}: {
  readonly residents: ResidentDecorations;
  readonly tileRef: RefObject<HTMLElement | null>;
  readonly hostRef: RefObject<HTMLElement | null>;
  readonly avatarRef: RefObject<HTMLElement | null>;
  readonly ghostHostRef: RefObject<HTMLElement | null>;
  readonly opacity?: number;
  readonly entranceEffectScale: number;
}) {
  const specs = use(residentSpecs(residents));
  const [isEntranceActive, setEntranceActive] = useState(true);
  const suspended =
    specs.entrance !== null && isEntranceActive ? specs.hiddenDuringEntrance : NOTHING_HIDDEN;
  return (
    <>
      {specs.entrance !== null && (
        <SeatEntranceBoundary
          key={specs.entrance.id}
          entranceId={specs.entrance.id}
          onFailure={() => setEntranceActive(false)}
        >
          <SeatEntrance
            spec={specs.entrance}
            tileRef={tileRef}
            hostRef={hostRef}
            avatarRef={avatarRef}
            ghostHostRef={ghostHostRef}
            onActiveChange={setEntranceActive}
            opacity={opacity}
            effectScale={entranceEffectScale}
          />
        </SeatEntranceBoundary>
      )}
      <SeatDecoration
        decorations={specs.decorations}
        suspended={suspended}
        tileRef={tileRef}
        hostRef={hostRef}
        opacity={opacity}
      />
    </>
  );
}
