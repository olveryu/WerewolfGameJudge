/**
 * The pseudo-element handles React 19.3 passes to `<ViewTransition>` callbacks
 * (react.dev/reference/react/ViewTransition, "View Transition Instance"; react-dom
 * `createViewTransitionInstance`). `@types/react` 19.3.0 lists only `name`.
 */
import 'react';

declare module 'react' {
  interface ViewTransitionPseudoElement {
    animate(
      keyframes: Keyframe[] | PropertyIndexedKeyframes,
      options?: number | KeyframeAnimationOptions,
    ): Animation;
    getAnimations(): Animation[];
    getComputedStyle(): CSSStyleDeclaration;
  }

  interface ViewTransitionInstance {
    group: ViewTransitionPseudoElement;
    imagePair: ViewTransitionPseudoElement;
    old: ViewTransitionPseudoElement;
    new: ViewTransitionPseudoElement;
  }
}
