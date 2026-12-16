/**
 * A decoration's static still: its SVG artwork composed as the stage places it at each layer's
 * still moment (`stillAt`, else its `phase`), as one SVG document: what a frame's or pet's baked reward still is rasterised from
 * (`rewardStillFrame.ts`, `scripts/reward-thumbs/`).
 *
 * Moving particles (dots, lines, rings, flowing dashes) carry no shape of their own and are left
 * out, so a part the still must keep (a blinking eye) is a layer, not a dot; a morph draws its `still`; Pixi-drawn art has no SVG form, so a decoration using it has no
 * still and fails fast. A bundled bitmap is embedded as a data URL: an SVG shown through `<img>`
 * loads no external resource.
 */
import type { DecorationNode, DecorationSpec } from './decoration';
import { svgDocument } from './svgTexture';

/** Every bitmap URL a decoration draws, in tree order. */
function imageSources(nodes: readonly DecorationNode[], size: number): string[] {
  return nodes.flatMap((node) => {
    if (node.kind === 'image') return [node.art(size).src];
    if (node.kind === 'layer') return imageSources(node.children ?? [], size);
    if (node.kind === 'group') return imageSources(node.children, size);
    return [];
  });
}

async function fileDataUrl(src: string): Promise<string> {
  const response = await fetch(src, { mode: 'cors' });
  if (!response.ok) {
    throw new Error(`[FAIL-FAST] Decoration bitmap ${src} answered ${response.status}`);
  }
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error(`[FAIL-FAST] Decoration bitmap ${src} did not read as a data URL`));
    };
    reader.onerror = () => {
      reject(
        new Error(`[FAIL-FAST] Decoration bitmap ${src} failed to read`, { cause: reader.error }),
      );
    };
    reader.readAsDataURL(blob);
  });
}

function nodeMarkup(
  node: DecorationNode,
  size: number,
  decorationId: string,
  embedded: ReadonlyMap<string, string>,
): string {
  switch (node.kind) {
    case 'dot':
    case 'line':
    case 'ring':
    case 'dashFlow':
      return '';
    case 'svg':
      return svgDocument(node.art(size), 1);
    case 'image': {
      const artwork = node.art(size);
      const href = embedded.get(artwork.src);
      if (href === undefined) {
        throw new Error(`[FAIL-FAST] Bitmap ${artwork.src} of "${decorationId}" was not embedded`);
      }
      return `<image href="${href}" width="${artwork.width}" height="${artwork.height}" preserveAspectRatio="none"/>`;
    }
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
      const frame = node.sample(node.stillAt ?? node.phase ?? 0, size);
      const box = node.box?.(size);
      const pivotX = box ? box.width / 2 : 0;
      const pivotY = box ? box.height / 2 : 0;
      const children = (node.children ?? [])
        .map((child) => nodeMarkup(child, size, decorationId, embedded))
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
      const children = node.children
        .map((child) => nodeMarkup(child, size, decorationId, embedded))
        .join('');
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
 * The still of `spec` drawn on a `size` px square, as an SVG data URL for an `<img>`. Art that
 * overflows its anchor box (`DecorationSpec.overflow`) is scaled into the square with it.
 *
 * @throws when the decoration draws art that has no SVG form, or a bitmap fails to load
 */
export async function decorationStillUrl(spec: DecorationSpec, size: number): Promise<string> {
  const sources = [...new Set(imageSources(spec.nodes, size))];
  const embedded = new Map(
    await Promise.all(sources.map(async (src) => [src, await fileDataUrl(src)] as const)),
  );
  const body = spec.nodes.map((node) => nodeMarkup(node, size, spec.id, embedded)).join('');
  const bleed = size * (spec.overflow ?? 0);
  const side = size + 2 * bleed;
  const document =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" ` +
    `viewBox="${-bleed} ${-bleed} ${side} ${side}" overflow="visible">${body}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(document)}`;
}
