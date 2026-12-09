/**
 * Error isolation for the room seat board's scene layer (docs/web-client-rewrite.md §5.3).
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { errorReport } from '@/scene/errorReport';
import { log } from '@/utils/logger';

const sceneLog = log.extend('Scene');

interface RoomSceneLayerBoundaryProps {
  /** Which part of the layer this instance wraps, for the log: `canvas` or `seat <n>`. */
  readonly part: string;
  /** Tells the board to unmount its whole scene layer. */
  readonly onFailure: () => void;
  readonly children: ReactNode;
}

/**
 * Wraps one part of the board's scene layer: the WebGL canvas, or a seat's frame, flair, pet and
 * entrance. The stage draws these over the seat DOM, which renders without them, so a failure
 * here (no WebGL context, a bitmap that still fails after `decodeBundledImage`'s retries, a
 * failed rasterisation) hides the decorations instead of failing the room: this instance renders
 * nothing and `onFailure` makes the board drop every other part too, so the layer is either
 * whole or absent. React's root `onCaughtError` (`main.tsx`) reports the error to Sentry with
 * its cause chain; the log here records which part caught it, with the error's name, message,
 * stack and cause chain (`errorReport`). React keeps one component stack per thrown value, so
 * when one error reaches several parts (no WebGL context reaches the canvas and every seat) each
 * log carries the stack of the first part that threw it; `part` is what tells the logs apart.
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
      'Room scene layer failed; the board shows no decorations',
      { part: this.props.part, ...errorReport(error), componentStack: info.componentStack },
      error,
    );
    this.props.onFailure();
  }

  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}
