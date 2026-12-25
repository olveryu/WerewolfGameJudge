/**
 * Live previews on the scene layer: an avatar tile that shows a frame, flair, pet or seat entrance
 * through the room's own scene code, and the one scene host a page puts over its previews. Only a
 * single live look uses it (the appearance hero, the settings profile, the profile card, the
 * stills' bake bench); grids that scroll show stills instead (`RewardStill`).
 */
import './ResidentPreview.css';

import {
  type ReactNode,
  type RefObject,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { Avatar } from '@/components/avatar/Avatar';
import { AVATAR_CONCENTRIC_CLASS } from '@/components/avatar/avatarConcentric';
import { RoomSeatResidents, RoomSeatSceneCanvas } from '@/features/room/components/RoomSeatScene';
import { displaySettings } from '@/features/settings/displaySettings';
import { ROOM_ENTRANCE_EFFECT_SCALE } from '@/scene/entrance';
import { type ResidentDecorations, wearsFrame } from '@/scene/residentDecorations';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';

import { RewardStill, stillRewardOf } from './RewardStill';

/**
 * The page's scene canvas host, laid over the previews' shared positioned container. A host in
 * a dialog takes the canvas over the page's while the dialog is open. Renders nothing while the
 * user prefers reduced motion.
 */
export function ResidentSceneLayer({ hostRef }: { hostRef: RefObject<HTMLDivElement | null> }) {
  const display = useSyncExternalStore(displaySettings.subscribe, displaySettings.getSnapshot);
  const prefersReducedMotion = usePrefersReducedMotion();
  if (prefersReducedMotion) return null;
  return (
    <div ref={hostRef} className="resident-scene-host" aria-hidden>
      <Suspense fallback={null}>
        <RoomSeatSceneCanvas hostRef={hostRef} frameRate={display.sceneFrameRate} />
      </Suspense>
    </div>
  );
}

/** Whether `ref` is fully inside its scroll root (or the viewport), so stage drawing never spills. */
function useFullyVisible(
  ref: RefObject<HTMLElement | null>,
  scrollRootRef: RefObject<HTMLElement | null> | undefined,
): boolean {
  const [isVisible, setVisible] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) throw new Error('Resident preview tile is not mounted');
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (entry) setVisible(entry.intersectionRatio >= 1);
      },
      { root: scrollRootRef?.current ?? null, threshold: 1 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, scrollRootRef]);
  return isVisible;
}

interface ResidentAvatarTileProps {
  readonly userId: string;
  readonly avatarUrl: string | null;
  /** The decorations to preview; null shows the plain avatar. */
  readonly residents: ResidentDecorations | null;
  /** The page's {@link ResidentSceneLayer} host. */
  readonly sceneHostRef: RefObject<HTMLDivElement | null>;
  /** The scroll container the tile lives in; absent for a tile outside any scroller. */
  readonly scrollRootRef?: RefObject<HTMLElement | null>;
  /** Magnifies the entrance's effect layers only: a reward still's bake (`RewardThumbBench`). */
  readonly entranceEffectScale?: number;
  /**
   * Wraps the stage-drawn decorations, not the avatar: the room's profile card puts them in its
   * scene layer boundary (`RoomSceneLayerBoundary`), as the seat board does for a seat's.
   */
  readonly wrapDecorations?: (decorations: ReactNode) => ReactNode;
}

/** The tile's classes: its corners are concentric with the avatar it holds. */
const TILE_CLASS = `resident-tile ${AVATAR_CONCENTRIC_CLASS}`;

/**
 * An avatar tile with its decorations drawn by the room seat scene. Sized by its parent; the
 * animated decorations mount only while fully visible. Reduced motion keeps the static frame.
 */
export function ResidentAvatarTile({
  userId,
  avatarUrl,
  residents,
  sceneHostRef,
  scrollRootRef,
  entranceEffectScale = ROOM_ENTRANCE_EFFECT_SCALE,
  wrapDecorations = (decorations) => decorations,
}: ResidentAvatarTileProps) {
  const tileRef = useRef<HTMLSpanElement>(null);
  const avatarRef = useRef<HTMLSpanElement>(null);
  const ghostHostRef = useRef<HTMLSpanElement>(null);
  const isVisible = useFullyVisible(tileRef, scrollRootRef);
  const prefersReducedMotion = usePrefersReducedMotion();
  const shownResidents = isVisible && !prefersReducedMotion ? residents : null;
  const hasEntrance = shownResidents?.entranceId != null;
  return (
    <span ref={tileRef} className={TILE_CLASS} data-framed={wearsFrame(residents)}>
      <span className="resident-tile-stage" data-entrance={hasEntrance}>
        {hasEntrance && <span ref={ghostHostRef} className="resident-tile-ghosts" />}
        <span ref={avatarRef} className="resident-tile-avatar">
          {prefersReducedMotion && residents?.frameId != null ? (
            <RewardStill
              reward={stillRewardOf('frame', residents.frameId)}
              frameAvatar={{ userId, avatarUrl }}
            />
          ) : (
            <Avatar userId={userId} avatarUrl={avatarUrl} size="fill" />
          )}
        </span>
      </span>
      {shownResidents !== null &&
        wrapDecorations(
          <Suspense fallback={null}>
            <RoomSeatResidents
              residents={shownResidents}
              tileRef={tileRef}
              hostRef={sceneHostRef}
              avatarRef={avatarRef}
              ghostHostRef={ghostHostRef}
              entranceEffectScale={entranceEffectScale}
            />
          </Suspense>,
        )}
    </span>
  );
}
