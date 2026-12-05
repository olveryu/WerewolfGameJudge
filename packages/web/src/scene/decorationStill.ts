/**
 * A decoration's static still: its SVG artwork composed as the stage places it at the loop's
 * start, as one SVG document. Used where a live stage cannot follow (a card that tilts in CSS 3D).
 *
 * Moving particles (dots, lines, rings, flowing dashes) carry no shape of their own and are left
 * out; a morph draws its `still`; Pixi-drawn art has no SVG form, so a decoration using it has no
 * still and fails fast.
 */
import type { DecorationNode, DecorationSpec } from './decoration';
import { svgDocument } from './svgTexture';

function nodeMarkup(node: DecorationNode, size: number, decorationId: string): string {
  switch (node.kind) {
    case 'dot':
    case 'line':
    case 'ring':
    case 'dashFlow':
      return '';
    case 'svg':
      return svgDocument(node.art(size), 1);
    case 'morph':
      if (node.still === undefined) {
        throw new Error(`[FAIL-FAST] Morph of "${decorationId}" has no still artwork`);
      }
      return svgDocument(node.still(size), 1);
    case 'path':
    case 'static':
      throw new Error(`[FAIL-FAST] "${decorationId}" draws ${node.kind} art, which has no still`);
    case 'layer': {
      if (node.art !== undefined) {
        throw new Error(
          `[FAIL-FAST] Layer of "${decorationId}" draws Pixi art, which has no still`,
        );
      }
      const frame = node.sample(node.phase ?? 0, size);
      const box = node.box?.(size);
      const pivotX = box ? box.width / 2 : 0;
      const pivotY = box ? box.height / 2 : 0;
      const children = (node.children ?? [])
        .map((child) => nodeMarkup(child, size, decorationId))
        .join('');
      return (
        `<g opacity="${Math.min(1, Math.max(0, frame.opacity))}" transform="translate(${frame.x} ${frame.y}) ` +
        `rotate(${frame.rotateDeg}) scale(${frame.scaleX} ${frame.scaleY}) translate(${-pivotX} ${-pivotY})">` +
        `${children}</g>`
      );
    }
    case 'group': {
      const place = node.place(size);
      const cx = place.width / 2;
      const cy = place.height / 2;
      const clipId = `${decorationId}-clip-${place.left}-${place.top}-${place.width}`;
      const children = node.children.map((child) => nodeMarkup(child, size, decorationId)).join('');
      const clip = node.clip
        ? `<clipPath id="${clipId}"><rect width="${place.width}" height="${place.height}"/></clipPath>`
        : '';
      return (
        `<g transform="translate(${place.left + cx} ${place.top + cy}) scale(${place.scaleX} ${place.scaleY}) ` +
        `translate(${-cx} ${-cy})">${clip}<g${node.clip ? ` clip-path="url(#${clipId})"` : ''}>` +
        `${children}</g></g>`
      );
    }
  }
}

/**
 * The still of `spec` drawn on a `size` px square, as an SVG data URL for an `<img>`.
 *
 * @throws when the decoration draws art that has no SVG form
 */
export function decorationStillUrl(spec: DecorationSpec, size: number): string {
  const body = spec.nodes.map((node) => nodeMarkup(node, size, spec.id)).join('');
  const document =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="0 0 ${size} ${size}" overflow="visible">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(document)}`;
}
