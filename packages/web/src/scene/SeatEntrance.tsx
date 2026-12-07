import './seatEntrance.css';

import {
  Component,
  type ErrorInfo,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { resolveCssLength } from '@/scene/cssLength';
import {
  type AvatarCoverage,
  type AvatarPose,
  ENTRANCE_REPLAY_DELAY_MS,
  type EntranceGeometry,
  type EntranceSpec,
} from '@/scene/entrance';
import { sceneStagePromise } from '@/scene/sceneStagePromise';
import { offsetInHost } from '@/scene/SeatDecoration';
import type { EntranceHandle } from '@/scene/stageEntrance';
import { type SeatGeometryBinding, useSeatGeometry } from '@/scene/useSeatGeometry';

interface SeatEntranceProps {
  spec: EntranceSpec;
  /** The seat's tile; the entrance square is its border box. */
  tileRef: RefObject<HTMLElement | null>;
  /** The element `SceneCanvas` covers. */
  hostRef: RefObject<HTMLElement | null>;
  /** The DOM avatar the entrance moves. */
  avatarRef: RefObject<HTMLElement | null>;
  /** An element React leaves empty, behind the avatar, that receives ghost copies. */
  ghostHostRef: RefObject<HTMLElement | null>;
  /** `true` while a play is in progress (the seat hides its flair and pet). */
  onActiveChange: (active: boolean) => void;
  /** Opacity of the stage-drawn effect, for dimmed (locked) picker cells. */
  opacity: number;
  /** Magnifies the effect layers only: 1 in rooms, the spec's `thumbEffectScale` in a bake. */
  effectScale: number;
}

function relativeBox(element: HTMLElement, host: HTMLElement, origin: { x: number; y: number }) {
  const offset = offsetInHost(element, host);
  return {
    x: offset.x - origin.x,
    y: offset.y - origin.y,
    width: element.offsetWidth,
    height: element.offsetHeight,
  };
}

/** The avatar's rounded box; the transparent wolf-paw fallback is covered as a box too. */
function measureCoverage(
  avatar: HTMLElement,
  host: HTMLElement,
  origin: { x: number; y: number },
): AvatarCoverage {
  const picture = avatar.querySelector<HTMLElement>('.avatar');
  if (!picture) {
    throw new Error('Seat avatar has no picture to cover');
  }
  const box = relativeBox(picture, host, origin);
  const radius = resolveCssLength(getComputedStyle(picture).borderTopLeftRadius, box.width);
  return { ...box, radius };
}

function measureEntrance(
  tile: HTMLElement,
  host: HTMLElement,
  avatar: HTMLElement,
): EntranceGeometry {
  const origin = offsetInHost(tile, host);
  const avatarBox = relativeBox(avatar, host, origin);
  return {
    ...origin,
    size: tile.offsetWidth,
    cornerRadius: resolveCssLength(getComputedStyle(tile).borderTopLeftRadius, tile.offsetWidth),
    pivotX: avatarBox.x + avatarBox.width / 2,
    pivotY: avatarBox.y + avatarBox.height / 2,
    coverage: measureCoverage(avatar, host, origin),
  };
}

/** RN transform order `[translate, rotate, scale]`, then the 3D turn with an 800 px perspective. */
function cssTransform(pose: AvatarPose): string {
  const turn = pose.rotateYDeg === 0 ? '' : ` perspective(800px) rotateY(${pose.rotateYDeg}deg)`;
  return `translate(${pose.translateX}px, ${pose.translateY}px) rotate(${pose.rotateDeg}deg) scale(${pose.scale})${turn}`;
}

/**
 * The pose reaches seatEntrance.css as custom properties; `data-entrance-pose` marks the element
 * as posed (seatEntrance.css applies them only then).
 */
function applyPose(element: HTMLElement, pose: AvatarPose): void {
  element.dataset.entrancePose = '';
  element.style.setProperty('--entrance-opacity', String(Math.min(1, Math.max(0, pose.opacity))));
  element.style.setProperty('--entrance-transform', cssTransform(pose));
  element.style.setProperty(
    '--entrance-clip',
    pose.clipTop === 0 && pose.clipRight === 0
      ? 'none'
      : `inset(${pose.clipTop * 100}% ${pose.clipRight * 100}% 0 0)`,
  );
}

function clearPose(element: HTMLElement): void {
  delete element.dataset.entrancePose;
  element.style.removeProperty('--entrance-opacity');
  element.style.removeProperty('--entrance-transform');
  element.style.removeProperty('--entrance-clip');
}

/** Poses the avatar (the last pose) and ghost copies cloned from it (the earlier ones). */
function applyPoses(avatar: HTMLElement, ghostHost: HTMLElement, poses: readonly AvatarPose[]) {
  const ghostCount = poses.length - 1;
  if (ghostHost.childElementCount !== ghostCount) {
    ghostHost.replaceChildren(...Array.from({ length: ghostCount }, () => avatar.cloneNode(true)));
  }
  poses.forEach((pose, index) => {
    const isAvatar = index === ghostCount;
    const element = isAvatar ? avatar : ghostHost.children[index];
    if (!(element instanceof HTMLElement)) {
      throw new Error('Seat entrance ghost is missing');
    }
    applyPose(element, pose);
  });
}

/**
 * Plays a seat's entrance on the scene stage: when it mounts (a player sits down, or the seat
 * is shown with its player already seated), then again `ENTRANCE_REPLAY_DELAY_MS` after each
 * completion, as the previous room tile's looping entrance did. Moves the DOM avatar through its
 * style and restores it on unmount. Suspends until PixiJS and the entrance's bitmaps have loaded.
 */
export function SeatEntrance({
  spec,
  tileRef,
  hostRef,
  avatarRef,
  ghostHostRef,
  onActiveChange,
  opacity,
  effectScale,
}: SeatEntranceProps) {
  const [preparationError, setPreparationError] = useState<Error | null>(null);
  const stage = use(sceneStagePromise());
  if (preparationError !== null) throw preparationError;

  const preparation = stage.prepareEntrance(spec);
  return (
    <EntrancePreparationBoundary
      stage={stage}
      spec={spec}
      preparation={preparation}
      onError={setPreparationError}
    >
      <PreparedSeatEntrance
        spec={spec}
        tileRef={tileRef}
        hostRef={hostRef}
        avatarRef={avatarRef}
        ghostHostRef={ghostHostRef}
        onActiveChange={onActiveChange}
        opacity={opacity}
        effectScale={effectScale}
        stage={stage}
        preparation={preparation}
      />
    </EntrancePreparationBoundary>
  );
}

class EntrancePreparationBoundary extends Component<
  {
    readonly stage: Awaited<ReturnType<typeof sceneStagePromise>>;
    readonly spec: EntranceSpec;
    readonly preparation: ReturnType<
      Awaited<ReturnType<typeof sceneStagePromise>>['prepareEntrance']
    >;
    readonly onError: (error: Error) => void;
    readonly children: ReactNode;
  },
  { readonly error: Error | null }
> {
  state: { readonly error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, _errorInfo: ErrorInfo): void {
    this.props.stage.forgetFailedEntrance(this.props.spec, this.props.preparation);
    this.props.onError(error);
  }

  render() {
    if (this.state.error !== null) return null;
    return this.props.children;
  }
}

function PreparedSeatEntrance({
  spec,
  tileRef,
  hostRef,
  avatarRef,
  ghostHostRef,
  onActiveChange,
  opacity,
  effectScale,
  stage,
  preparation,
}: SeatEntranceProps & {
  readonly stage: Awaited<ReturnType<typeof sceneStagePromise>>;
  readonly preparation: ReturnType<
    Awaited<ReturnType<typeof sceneStagePromise>>['prepareEntrance']
  >;
}) {
  const images = use(preparation);
  const handleRef = useRef<EntranceHandle | null>(null);

  const mount = useCallback((): SeatGeometryBinding => {
    const tile = tileRef.current;
    const host = hostRef.current;
    const avatar = avatarRef.current;
    const ghostHost = ghostHostRef.current;
    if (!tile || !host || !avatar || !ghostHost) {
      throw new Error('SeatEntrance tile, host or avatar is not mounted');
    }
    let replay: ReturnType<typeof setTimeout> | undefined;
    const handle = stage.mountEntrance(
      spec,
      images,
      host,
      {
        applyAvatar: (poses) => applyPoses(avatar, ghostHost, poses),
        onActiveChange: (active) => {
          onActiveChange(active);
          if (active) {
            ghostHost.replaceChildren();
          } else {
            replay = setTimeout(() => handle.play(), ENTRANCE_REPLAY_DELAY_MS);
          }
        },
      },
      effectScale,
    );
    handleRef.current = handle;
    // The hook aligns right after `mount` returns, in the same Effect; a play draws
    // nothing until the handle has geometry, so starting it first shows nothing unaligned.
    handle.play();
    return {
      elements: [tile, avatar],
      host,
      align: () => handle.setGeometry(measureEntrance(tile, host, avatar)),
      dispose: () => {
        clearTimeout(replay);
        handleRef.current = null;
        handle.destroy();
        clearPose(avatar);
        ghostHost.replaceChildren();
      },
    };
  }, [stage, spec, images, tileRef, hostRef, avatarRef, ghostHostRef, onActiveChange, effectScale]);
  useSeatGeometry(mount);

  // Keyed on `mount`: every re-mount creates a fresh handle that must receive the current opacity.
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) throw new Error('SeatEntrance handle is not mounted');
    handle.setOpacity(opacity);
  }, [mount, opacity]);

  return null;
}
