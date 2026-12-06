/**
 * Drawing helpers for decoration art: SVG path data and viewBox scaling, which
 * the React Native client drew with react-native-svg.
 */
import { type GraphicsContext, GraphicsPath } from 'pixi.js';

/** Parses SVG path data (`d`). */
export function svgPath(d: string): GraphicsPath {
  return new GraphicsPath(d);
}

/**
 * Maps a square `viewBox` (`0 0 viewBox viewBox`, or centred when `centred`) onto `size` pixels
 * for the shapes drawn after it. PixiJS transforms shape points but not stroke widths, so
 * strokes authored in viewBox units are multiplied by the returned unit.
 */
export function applyViewBox(
  context: GraphicsContext,
  size: number,
  viewBox: number,
  centred = false,
): number {
  const unit = size / viewBox;
  context.setTransform(unit, 0, 0, unit, centred ? size / 2 : 0, centred ? size / 2 : 0);
  return unit;
}
