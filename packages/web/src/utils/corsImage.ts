/**
 * The one way script loads an image: a detached `<img>` in CORS mode (`crossOrigin = 'anonymous'`)
 * with `src` set last, so the request starts in that mode.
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
  src: string,
  fetchPriority?: Exclude<HTMLImageElement['fetchPriority'], 'auto'>,
): HTMLImageElement {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  if (fetchPriority !== undefined) image.fetchPriority = fetchPriority;
  image.src = src;
  return image;
}
