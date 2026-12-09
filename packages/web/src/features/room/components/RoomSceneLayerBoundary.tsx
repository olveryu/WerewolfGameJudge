/**
 * Error isolation for the room's scene layer — the seat board and the player profile card
 * (docs/web-client-rewrite.md §5.3).
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';

import { errorAttributes, log } from '@/utils/logger';

const sceneLog = log.extend('Scene');

/**
 * Each thrown value's log attributes, taken when React first hands it to a boundary. React calls
 * the root `onCaughtError` (Sentry's `reactErrorHandler`) before `componentDidCatch`, and Sentry
 * appends a synthetic React ErrorBoundary error to the thrown value's `cause` chain on every
 * catch; `getDerivedStateFromError` runs in the render phase, before any of that, so the
 * attributes recorded there are the error as thrown. Keyed by the thrown value because one error
 * (no WebGL context) reaches several parts and is thrown again on every remount.
 */
const attributesByThrownValue = new WeakMap<object, Record<string, string>>();

function thrownValueAttributes(error: unknown): Record<string, string> {
  if (typeof error !== 'object' || error === null) return errorAttributes(error);
  const recorded = attributesByThrownValue.get(error);
  if (recorded !== undefined) return recorded;
  const attributes = errorAttributes(error);
  attributesByThrownValue.set(error, attributes);
  return attributes;
}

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
 * the same way. React's root `onCaughtError` (`main.tsx`) reports the error to Sentry with its
 * cause chain; the log here records which part caught it, with the error's name, message, stack and
 * cause chain as thrown (`errorAttributes`, recorded before Sentry extends the chain). React keeps
 * one component stack per thrown value, so when one error reaches several parts (no WebGL context
 * reaches the canvas and every seat) each log carries
 * the stack of the first part that threw it; `part` is what tells the logs apart.
 */
export class RoomSceneLayerBoundary extends Component<
  RoomSceneLayerBoundaryProps,
  { readonly failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(error: unknown): { failed: boolean } {
    thrownValueAttributes(error);
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    sceneLog.error(
      'Room scene layer failed; its decorations are hidden',
      {
        part: this.props.part,
        ...thrownValueAttributes(error),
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
