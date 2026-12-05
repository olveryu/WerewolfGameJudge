/**
 * The pack opening's easings, dependency-free: `gachaPalette` publishes the spring to CSS and
 * the Stylelint config loads that module, so this file must not import the engine.
 */
/** Damped spring (ζ 0.42, about 20% overshoot) sampled into a CSS `linear()` easing. */
function springEasing(zeta = 0.42, points = 40): string {
  const omega = 2 * Math.PI * 1.55;
  const damped = omega * Math.sqrt(1 - zeta * zeta);
  const stops: string[] = [];
  for (let index = 0; index <= points; index++) {
    const t = index / points;
    const x =
      1 -
      Math.exp(-zeta * omega * t) *
        (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t));
    stops.push(index === points ? '1' : x.toFixed(3));
  }
  return `linear(${stops.join(',')})`;
}

export const PACK_SPRING = springEasing();
export const PACK_EASE_OUT = 'cubic-bezier(.22,1,.36,1)';

/** Ash drifting down after the tear: a slow settle. */
export const PACK_EASE_ASH = 'cubic-bezier(.15,.6,.35,1)';
/** Shreds falling from the torn edge: quicker than the ash. */
export const PACK_EASE_SHRED = 'cubic-bezier(.3,.6,.5,1)';
/** The seal strip curling away. */
export const PACK_EASE_STRIP = 'cubic-bezier(.25,.7,.4,1)';
/** The empty pack falling out of frame: gathers speed (ease-in). */
export const PACK_EASE_DROP = 'cubic-bezier(.5,0,.75,0)';
