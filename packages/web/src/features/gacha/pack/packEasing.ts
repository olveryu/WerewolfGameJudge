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
