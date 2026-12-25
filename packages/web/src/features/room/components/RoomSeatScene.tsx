/**
 * Scene layer of the room seat board. Code is available at start-up; decorations and the WebGL
 * application are instantiated only when a visible scene needs them.
 */
import { type RefObject, use, useEffect, useState } from 'react';

import { prepareImages } from '@/platform/assets/preload';
import { type DecorationSpec, imageSources } from '@/scene/decoration';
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
import { cacheLoadByKey } from '@/utils/cacheLoad';
import { assetLog } from '@/utils/logger';

interface ResidentSpecs {
  readonly entrance: EntranceSpec | null;
  /** Back to front: frame, flair, pet (the previous seat tile's order). */
  readonly decorations: readonly DecorationSpec[];
  /** Flair and pet, which the previous tile hid while its entrance played. */
  readonly hiddenDuringEntrance: ReadonlySet<DecorationSpec>;
}

const NOTHING_HIDDEN: ReadonlySet<DecorationSpec> = new Set();

function loadOptional<Id, Spec>(id: Id | null, load: (id: Id) => Promise<Spec>) {
  return id === null ? Promise.resolve(null) : load(id);
}

/**
 * One promise per residents object (`cacheLoadByKey`, keyed by identity), so the seat's effects
 * stay mounted. `resolveResidentDecorations` hands out one object per combination.
 */
const residentSpecs: (residents: ResidentDecorations) => Promise<ResidentSpecs> = cacheLoadByKey(
  (residents: ResidentDecorations) => {
    const { frameId, flairId, petId, entranceId } = residents;
    const flair = flairId === null ? null : FLAIR_SPECS.get(flairId);
    if (flair === undefined) {
      throw new Error(`Missing seat flair spec for "${flairId}"`);
    }
    return Promise.all([
      loadOptional(frameId, loadFrameSpec),
      loadOptional(petId, loadPetSpec),
      loadOptional(entranceId, loadEntranceSpec),
    ]).then(([frame, pet, entrance]) => ({
      entrance,
      decorations: [frame, flair, pet].filter((spec) => spec !== null),
      hiddenDuringEntrance: new Set([flair, pet].filter((spec) => spec !== null)),
    }));
  },
);

/** Decode the viewer's equipped bitmaps during room entry, before seating creates a renderer. */
export function useWarmSeatScene(residents: ResidentDecorations | null): void {
  useEffect(() => {
    if (!residents) return;
    let active = true;
    let release: (() => void) | undefined;
    void residentSpecs(residents)
      .then(({ entrance, decorations }) => {
        if (!active) return;
        // The tile size scales the artwork's box, not the bundled file.
        const images = [
          ...(entrance?.images ?? []),
          ...decorations.flatMap(({ nodes }) => imageSources(nodes, 1)),
        ];
        release = prepareImages(images, 'seat cosmetics', 'next').release;
      })
      .catch((error: unknown) => {
        assetLog.warn('Seat cosmetic preparation failed', { ...residents }, error);
      });
    return () => {
      active = false;
      release?.();
    };
  }, [residents]);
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
 * the seat mounts and replays after each pause; flair and pet hide while it plays.
 * `entranceEffectScale` magnifies the entrance's effect layers for a reward still's bake
 * (`ROOM_ENTRANCE_EFFECT_SCALE` everywhere else).
 */
export function RoomSeatResidents({
  residents,
  tileRef,
  hostRef,
  avatarRef,
  ghostHostRef,
  entranceEffectScale,
}: {
  readonly residents: ResidentDecorations;
  readonly tileRef: RefObject<HTMLElement | null>;
  readonly hostRef: RefObject<HTMLElement | null>;
  readonly avatarRef: RefObject<HTMLElement | null>;
  readonly ghostHostRef: RefObject<HTMLElement | null>;
  readonly entranceEffectScale: number;
}) {
  const specs = use(residentSpecs(residents));
  const [isEntranceActive, setEntranceActive] = useState(true);
  const suspended =
    specs.entrance !== null && isEntranceActive ? specs.hiddenDuringEntrance : NOTHING_HIDDEN;
  return (
    <>
      {specs.entrance !== null && (
        <SeatEntrance
          key={specs.entrance.id}
          spec={specs.entrance}
          tileRef={tileRef}
          hostRef={hostRef}
          avatarRef={avatarRef}
          ghostHostRef={ghostHostRef}
          onActiveChange={setEntranceActive}
          effectScale={entranceEffectScale}
        />
      )}
      <SeatDecoration
        decorations={specs.decorations}
        suspended={suspended}
        tileRef={tileRef}
        hostRef={hostRef}
      />
    </>
  );
}
