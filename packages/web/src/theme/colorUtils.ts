/**
 * colorUtils - pure color utility functions
 *
 * Provides lighten / alpha operations on hex color values for theme-derived colors
 * (e.g. faction glow / particle / gradient).
 * Pure functions; no dependencies; no React or services.
 */

/** Parse hex (#RRGGBB or #RGB) to [r, g, b] */
function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  if (h.length === 3) {
    return [parseInt(h[0]! + h[0]!, 16), parseInt(h[1]! + h[1]!, 16), parseInt(h[2]! + h[2]!, 16)];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Clamp value to 0–255 and convert to 2-digit hex */
function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.round(Math.max(0, Math.min(255, v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

/** Mix color toward white by the given amount (0–1) */
export function lighten(hex: string, amount: number): string {
  const [r, g, b] = parseHex(hex);
  return toHex(r + (255 - r) * amount, g + (255 - g) * amount, b + (255 - b) * amount);
}

/** `top` laid over `base` at `amount` (0–1) opacity, flattened to an opaque hex colour. */
export function mix(base: string, top: string, amount: number): string {
  const [r, g, b] = parseHex(base);
  const [tr, tg, tb] = parseHex(top);
  return toHex(
    tr * amount + r * (1 - amount),
    tg * amount + g * (1 - amount),
    tb * amount + b * (1 - amount),
  );
}

/** The color at `alpha` opacity (0–1) as `rgb(r g b / a%)`. */
export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgb(${r} ${g} ${b} / ${Math.round(alpha * 100)}%)`;
}

/** An sRGB channel (0–255) on the linear scale. */
function linearChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

/** A hex colour's channels on the linear scale (shared by `luminance` and `toLab`). */
function linearRgb(hex: string): [number, number, number] {
  const [red, green, blue] = parseHex(hex);
  return [linearChannel(red), linearChannel(green), linearChannel(blue)];
}

/** WCAG 2 relative luminance. */
export function luminance(hex: string): number {
  const [red, green, blue] = linearRgb(hex);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** WCAG 2 contrast ratio between two hex colours. */
export function contrast(first: string, second: string): number {
  const firstLuminance = luminance(first);
  const secondLuminance = luminance(second);
  return (
    (Math.max(firstLuminance, secondLuminance) + 0.05) /
    (Math.min(firstLuminance, secondLuminance) + 0.05)
  );
}

/**
 * A colour the theme writes: `#RRGGBB`, `rgb(r g b / a%)` (withAlpha), `rgba(r, g, b, a)` (colors.ts
 * overlays) or `transparent`. Anything else is a theme bug and throws.
 */
export function parseColor(color: string): { rgb: [number, number, number]; alpha: number } {
  if (color === 'transparent') return { rgb: [0, 0, 0], alpha: 0 };
  if (color.startsWith('#')) return { rgb: parseHex(color), alpha: 1 };
  const slash = /^rgb\((\d+) (\d+) (\d+) \/ (\d+)%\)$/.exec(color);
  if (slash !== null)
    return {
      rgb: [Number(slash[1]), Number(slash[2]), Number(slash[3])],
      alpha: Number(slash[4]) / 100,
    };
  const legacy = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(color);
  if (legacy !== null)
    return {
      rgb: [Number(legacy[1]), Number(legacy[2]), Number(legacy[3])],
      alpha: Number(legacy[4]),
    };
  throw new Error(`colorUtils: unsupported colour "${color}"`);
}

/** The alpha of one layer of a colour stacked on another layer of the same colour (Porter-Duff over), to two decimals. */
export function stackAlpha(below: number, above: number): number {
  return Math.round(100 * (1 - (1 - below) * (1 - above))) / 100;
}

/**
 * Flattens a theme colour (opaque, translucent or transparent) over an opaque hex background
 * (the blend itself is `mix`).
 */
export function flatten(tint: string, background: string): string {
  const { rgb, alpha } = parseColor(tint);
  return mix(background, toHex(...rgb), alpha);
}

/** sRGB hex → CIELAB (D65 white), the space CIEDE2000 measures in. */
function toLab(hex: string): [number, number, number] {
  const [red, green, blue] = linearRgb(hex);
  const x = (0.4124564 * red + 0.3575761 * green + 0.1804375 * blue) / 0.95047;
  const y = 0.2126729 * red + 0.7151522 * green + 0.072175 * blue;
  const z = (0.0193339 * red + 0.119192 * green + 0.9503041 * blue) / 1.08883;
  const f = (value: number) =>
    value > 216 / 24389 ? Math.cbrt(value) : ((24389 / 27) * value + 16) / 116;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

const RAD = Math.PI / 180;

/** CIEDE2000 colour difference ΔE00 between two hex colours (Sharma, Wu & Dalal 2005). */
export function colorDifference(first: string, second: string): number {
  const [l1, a1, b1] = toLab(first);
  const [l2, a2, b2] = toLab(second);
  const chromaMean = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(chromaMean ** 7 / (chromaMean ** 7 + 25 ** 7)));
  const a1p = (1 + g) * a1;
  const a2p = (1 + g) * a2;
  const c1 = Math.hypot(a1p, b1);
  const c2 = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) =>
    b === 0 && a === 0 ? 0 : (((Math.atan2(b, a) / RAD) % 360) + 360) % 360;
  const h1 = hue(b1, a1p);
  const h2 = hue(b2, a2p);
  let hueDelta = 0;
  if (c1 * c2 !== 0) {
    hueDelta = h2 - h1;
    if (hueDelta > 180) hueDelta -= 360;
    else if (hueDelta < -180) hueDelta += 360;
  }
  const lightness = l2 - l1;
  const chroma = c2 - c1;
  const hueDifference = 2 * Math.sqrt(c1 * c2) * Math.sin((hueDelta / 2) * RAD);
  const lMean = (l1 + l2) / 2;
  const cMean = (c1 + c2) / 2;
  let hMean = h1 + h2;
  if (c1 * c2 !== 0) {
    if (Math.abs(h1 - h2) <= 180) hMean = (h1 + h2) / 2;
    else hMean = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const t =
    1 -
    0.17 * Math.cos((hMean - 30) * RAD) +
    0.24 * Math.cos(2 * hMean * RAD) +
    0.32 * Math.cos((3 * hMean + 6) * RAD) -
    0.2 * Math.cos((4 * hMean - 63) * RAD);
  const rotation = 30 * Math.exp(-(((hMean - 275) / 25) ** 2));
  const rc = 2 * Math.sqrt(cMean ** 7 / (cMean ** 7 + 25 ** 7));
  const sl = 1 + (0.015 * (lMean - 50) ** 2) / Math.sqrt(20 + (lMean - 50) ** 2);
  const sc = 1 + 0.045 * cMean;
  const sh = 1 + 0.015 * cMean * t;
  const rt = -Math.sin(2 * rotation * RAD) * rc;
  return Math.sqrt(
    (lightness / sl) ** 2 +
      (chroma / sc) ** 2 +
      (hueDifference / sh) ** 2 +
      rt * (chroma / sc) * (hueDifference / sh),
  );
}
