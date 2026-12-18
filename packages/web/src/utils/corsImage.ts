/**
 * The one way script loads an image: a detached `<img>` in CORS mode (`crossOrigin = 'anonymous'`)
 * with `src` set last (after `sizes` and `srcset` for a responsive image), so the request starts in
 * that mode and for the candidate the page shows.
 *
 * Every image the client loads uses CORS mode, the element in JSX included (eslint.config.mjs
 * `IMAGE_LOAD_SELECTORS`, index.html checked by `contracts/imageLoadMode.contract.test.ts`). Deploy
 * builds serve assets from the CDN origin, which answers a request with an `Origin` header with
 * `Access-Control-Allow-Origin` and omits `Vary: Origin`: once one load of a URL caches the no-cors
 * response, a later CORS load of the same URL reads that copy, fails its CORS check and shows a
 * broken image. One mode for every load keeps every cached copy usable, and a CORS image also
 * keeps a canvas it is drawn into (share capture, scene textures) untainted.
 */
export function createCorsImage(
  source: string | ResponsiveImage,
  fetchPriority?: Exclude<HTMLImageElement['fetchPriority'], 'auto'>,
): HTMLImageElement {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  if (fetchPriority !== undefined) image.fetchPriority = fetchPriority;
  if (typeof source === 'string') {
    image.src = source;
    return image;
  }
  image.sizes = source.sizes;
  image.srcset = source.srcSet;
  image.src = source.src;
  return image;
}

/**
 * An image the page shows at several widths: the `<img>` carries the same `srcSet` and `sizes`, so
 * a detached image built from it (`createCorsImage`) picks the same candidate for the same
 * viewport and warms the copy the page then shows.
 */
export interface ResponsiveImage {
  /** The smallest width, for a browser without `srcset`. */
  readonly src: string;
  readonly srcSet: string;
  readonly sizes: string;
}
