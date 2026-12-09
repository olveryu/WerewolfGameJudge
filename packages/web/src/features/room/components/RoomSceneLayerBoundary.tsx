/**
 * Error isolation for the room's scene layer — the seat board and the player profile card
 * (docs/web-client-rewrite.md §5.3).
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { log, thrownErrorAttributes } from '@/utils/logger';

const sceneLog = log.extend('Scene');

interface RoomSceneLayerBoundaryProps {
  /**
   * Which part of the layer this instance wraps, for the log: `canvas` or `seat <n>` on the seat
   * board, `profile canvas` or `profile avatar` on the profile card.
   */
  readonly part: string;
  /** Tells the owner (the board or the card) to unmount its whole scene layer. */
  readonly onFailure: () => void;
  readonly children: ReactNode;
}

/**
 * Wraps one part of a room scene layer: the WebGL canvas, or an avatar's frame, flair, pet and
 * entrance. The stage draws these over the seat and avatar DOM, which renders without them, so a
 * failure here (no WebGL context, a bitmap that still fails after `decodeBundledImage`'s retries, a
 * failed rasterisation) hides the decorations instead of failing the room: this instance renders
 * nothing and `onFailure` makes its owner drop every other part too, so the layer is either whole
 * or absent. It catches whatever the layer throws, a broken decoration spec or layout invariant
 * included: those also hide the decorations rather than fail the room, and reach Sentry and the log
 * the same way. React's root `onCaughtError` (`main.tsx`, `recordingThrownError`) records the thrown value
 * and then reports it to Sentry, which extends its cause chain; the log here records which part
 * caught it, with the error's name, message, stack and cause chain as recorded at the root
 * (`thrownErrorAttributes`). React keeps one component stack per thrown value, so when one error
 * reaches several parts (no WebGL context reaches the canvas and every seat) each log carries the
 * stack of the first part that threw it; `part` is what tells the logs apart.
 */
export class RoomSceneLayerBoundary extends Component<
  RoomSceneLayerBoundaryProps,
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    sceneLog.error(
      'Room scene layer failed; its decorations are hidden',
      {
        part: this.props.part,
        ...thrownErrorAttributes(error),
        componentStack: info.componentStack,
      },
      error,
    );
    this.props.onFailure();
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
