/**
 * Static SVG artwork → PixiJS texture.
 *
 * The previous client drew avatar frames as DOM SVG (react-native-svg on web), with linear and
 * radial gradients (including gradient strokes), group opacity, rotated groups and dash arrays.
 * PixiJS `Graphics.svg()` approximates a subset of that (no group compositing, no dashes), so the
 * browser's own SVG renderer rasterises the artwork instead: same renderer, same pixels. Each
 * texture is drawn at the seat's exact device-pixel size (crisp at every tile size, unlike a
 * pre-baked atlas scaled per viewport) and its texel grid matches the device-pixel grid. The
 * stage caches textures per `(art, size, resolution)` and destroys them with their last user.
 *
 * Bundled bitmaps (`ImageNode`) take the same route: decoded once per file, then resampled onto
 * a canvas at the seat's device-pixel size, so both kinds are canvas-backed textures that survive
 * WebGL context loss (PixiJS re-uploads them).
 */
import { ImageSource, Texture } from 'pixi.js';

import { FETCH_RETRY_BASE_MS, FETCH_RETRY_COUNT } from '@/config/networkRetry';
import type { ImageArtwork, SvgArtwork } from '@/scene/decoration';
import { errorReport } from '@/scene/errorReport';
import { log } from '@/utils/logger';

const textureLog = log.extend('SceneTexture');

/**
 * Decode attempts per bundled bitmap: the client's network retry policy (`config/networkRetry.ts`,
 * the one `ApiClient` uses), since `decode()` cannot tell a dropped download from a broken file.
 */
export const BITMAP_DECODE_ATTEMPTS = FETCH_RETRY_COUNT + 1;

/** Whole device pixels covering `artwork` at `resolution`. */
function pixelSize(
  artwork: Pick<SvgArtwork, 'width' | 'height'>,
  resolution: number,
): { width: number; height: number } {
  return {
    width: Math.ceil(artwork.width * resolution),
    height: Math.ceil(artwork.height * resolution),
  };
}

/**
 * A standalone SVG document drawing `artwork` at `resolution`: the viewBox is widened with the
 * pixel size rounded up, so one user unit keeps its scale and the artwork its origin.
 */
export function svgDocument(artwork: SvgArtwork, resolution: number): string {
  const pixels = pixelSize(artwork, resolution);
  const [minX, minY, width, height] = artwork.viewBox;
  const viewWidth = (width * pixels.width) / (artwork.width * resolution);
  const viewHeight = (height * pixels.height) / (artwork.height * resolution);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels.width}" height="${pixels.height}" ` +
    `viewBox="${minX} ${minY} ${viewWidth} ${viewHeight}" preserveAspectRatio="none">` +
    `${artwork.body}</svg>`
  );
}

/**
 * Rasterises `artwork` into a texture whose source resolution is `resolution`, so a sprite shows
 * it at `artwork.width × artwork.height` CSS px (rounded up to whole device pixels).
 *
 * @throws when the browser cannot decode the document
 */
export async function rasterizeSvg(artwork: SvgArtwork, resolution: number): Promise<Texture> {
  const pixels = pixelSize(artwork, resolution);
  const image = new Image(pixels.width, pixels.height);
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgDocument(artwork, resolution))}`;
  await image.decode();
  // Through a canvas, as PixiJS's own SVG loader does, so the upload sees plain pixels.
  return canvasTexture(image, pixels, resolution);
}

/** Draws `image` scaled onto a canvas of `pixels` and wraps it as a texture at `resolution`. */
function canvasTexture(
  image: HTMLImageElement,
  pixels: { width: number; height: number },
  resolution: number,
): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas 2D is unavailable for scene artwork');
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, pixels.width, pixels.height);
  return new Texture({
    source: new ImageSource({
      resource: canvas,
      resolution,
      alphaMode: 'premultiply-alpha-on-upload',
    }),
  });
}

/** Decoded bundled bitmaps by URL: every size of one file shares one download and decode. */
const decodedImages = new Map<string, Promise<HTMLImageElement>>();

/**
 * The bundled bitmap at `src`, decoded once. CORS-enabled (`crossOrigin = 'anonymous'`): deploy
 * builds serve assets from the CDN origin, and a tainted canvas could not be uploaded to WebGL.
 * A failed decode is retried with exponential backoff (`BITMAP_DECODE_ATTEMPTS`,
 * `FETCH_RETRY_BASE_MS` doubling), each failure logged; callers see one promise that settles
 * once.
 *
 * @throws when every attempt fails, with the URL, the attempt count and the last failure as
 *   `cause`. The failed entry is dropped, so a later caller decodes anew (a frame's next mount);
 *   an entrance keeps its first rejection (`SceneStage.prepareEntrance`), which `use()` needs to
 *   reach an error boundary.
 */
function decodeBundledImage(src: string): Promise<HTMLImageElement> {
  let decoded = decodedImages.get(src);
  if (decoded === undefined) {
    decoded = decodeWithRetry(src).catch((error: unknown) => {
      decodedImages.delete(src);
      throw error;
    });
    decodedImages.set(src, decoded);
  }
  return decoded;
}

async function decodeWithRetry(src: string): Promise<HTMLImageElement> {
  for (let attempt = 1; ; attempt += 1) {
    // A new element per attempt starts a new request instead of re-reading a failed one.
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = src;
    try {
      await image.decode();
      return image;
    } catch (error) {
      if (attempt === BITMAP_DECODE_ATTEMPTS) {
        throw new Error(`Scene bitmap ${src} failed to decode after ${attempt} attempts`, {
          cause: error,
        });
      }
      const delayMs = FETCH_RETRY_BASE_MS * 2 ** (attempt - 1);
      textureLog.warn(
        'Scene bitmap failed to decode, retrying',
        { src, attempt, attempts: BITMAP_DECODE_ATTEMPTS, delayMs, ...errorReport(error) },
        error,
      );
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Resamples the bitmap of `artwork` into a texture whose source resolution is `resolution`, so a
 * sprite shows it at `artwork.width × artwork.height` CSS px (rounded up to whole device pixels).
 *
 * @throws when the file cannot be fetched or decoded
 */
export async function rasterizeImage(artwork: ImageArtwork, resolution: number): Promise<Texture> {
  return canvasTexture(
    await decodeBundledImage(artwork.src),
    pixelSize(artwork, resolution),
    resolution,
  );
}

/**
 * The bundled bitmap at `src` as one texture at its own pixel size, mipmapped: an entrance draws
 * it at a different size every frame (sliding, scaling), so it is not resampled per seat.
 *
 * @throws when the file cannot be fetched or decoded
 */
export async function bitmapTexture(src: string): Promise<Texture> {
  const image = await decodeBundledImage(src);
  return new Texture({
    source: new ImageSource({
      resource: image,
      alphaMode: 'premultiply-alpha-on-upload',
      autoGenerateMipmaps: true,
    }),
  });
}
