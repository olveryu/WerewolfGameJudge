/**
 * captureElementPng: band planning, and the banded capture that rasterizes one SnapDOM clone
 * band by band, stitches the bands at device-pixel offsets and reports band progress.
 */
import { snapdom } from '@zumer/snapdom';

import { shareLog } from '@/utils/logger';

import {
  captureElementSegmentedPngBase64,
  MAX_CAPTURE_CANVAS_PIXELS,
  planCaptureBands,
  SEGMENTED_CAPTURE_BAND_HEIGHT_PX,
} from '../captureElementPng';

vi.mock('@zumer/snapdom', () => ({ snapdom: vi.fn() }));

describe('planCaptureBands', () => {
  it('splits a height into full bands plus a short final band', () => {
    expect(planCaptureBands(2500, 1024)).toEqual([
      { y: 0, height: 1024 },
      { y: 1024, height: 1024 },
      { y: 2048, height: 452 },
    ]);
  });

  it('returns one band when the height fits a single band', () => {
    expect(planCaptureBands(600, 1024)).toEqual([{ y: 0, height: 600 }]);
  });

  it('rejects non-positive heights', () => {
    expect(() => planCaptureBands(0, 1024)).toThrow('positive element height');
    expect(() => planCaptureBands(100, 0)).toThrow('band height must be positive');
  });
});

describe('captureElementSegmentedPngBase64', () => {
  function bandCanvas(width: number, height: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  it('rasterizes each band from one capture, stitches at scaled offsets and reports progress', async () => {
    vi.stubGlobal('devicePixelRatio', 2);
    const drawImage = vi.fn<(image: CanvasImageSource, x: number, y: number) => void>();
    // jsdom has no 2D context; the stitch only draws bands.
    const context2d = { drawImage } as unknown as CanvasRenderingContext2D;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((contextId: string) =>
      contextId === '2d' ? context2d : null) as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QQ');
    const toCanvas = vi.fn(async (options: { crop: { height: number } }) =>
      bandCanvas(800, options.crop.height * 2),
    );
    const totalHeight = SEGMENTED_CAPTURE_BAND_HEIGHT_PX + 200;
    vi.mocked(snapdom).mockResolvedValue({
      meta: { contentX: 3, contentY: 5, w0: 400, h0: totalHeight },
      toCanvas,
    } as unknown as Awaited<ReturnType<typeof snapdom>>);
    const progress: [number, number][] = [];

    const base64 = await captureElementSegmentedPngBase64(
      document.createElement('div'),
      (done, total) => progress.push([done, total]),
    );

    expect(base64).toBe('QQ');
    expect(snapdom).toHaveBeenCalledTimes(1);
    expect(toCanvas.mock.calls.map(([options]) => options)).toEqual([
      { dpr: 2, crop: { x: 3, y: 5, width: 400, height: SEGMENTED_CAPTURE_BAND_HEIGHT_PX } },
      { dpr: 2, crop: { x: 3, y: 5 + SEGMENTED_CAPTURE_BAND_HEIGHT_PX, width: 400, height: 200 } },
    ]);
    expect(drawImage.mock.calls.map(([, x, y]) => [x, y])).toEqual([
      [0, 0],
      [0, SEGMENTED_CAPTURE_BAND_HEIGHT_PX * 2],
    ]);
    expect(progress).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects an element without a positive width before capturing any band', async () => {
    const toCanvas = vi.fn();
    vi.mocked(snapdom).mockResolvedValue({
      meta: { contentX: 0, contentY: 0, w0: 0, h0: 600 },
      toCanvas,
    } as unknown as Awaited<ReturnType<typeof snapdom>>);

    await expect(
      captureElementSegmentedPngBase64(document.createElement('div'), vi.fn()),
    ).rejects.toThrow('positive element width');
    expect(toCanvas).not.toHaveBeenCalled();
  });

  /** Runs one stitched capture of a `width` × `height` element; returns its DPR and canvas. */
  async function stitchedCaptureOf(
    width: number,
    height: number,
    dpr: number,
  ): Promise<{ readonly scale: number; readonly canvas: { width: number; height: number } }> {
    vi.stubGlobal('devicePixelRatio', dpr);
    const stitched: HTMLCanvasElement[] = [];
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
      contextId: string,
    ) {
      if (contextId !== '2d') return null;
      stitched.push(this);
      return { drawImage: vi.fn() };
    } as HTMLCanvasElement['getContext']);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,QQ');
    const toCanvas = vi.fn(
      async (options: { readonly dpr: number; readonly crop: { height: number } }) =>
        bandCanvas(Math.ceil(width * options.dpr), Math.ceil(options.crop.height * options.dpr)),
    );
    vi.mocked(snapdom).mockResolvedValue({
      meta: { contentX: 0, contentY: 0, w0: width, h0: height },
      toCanvas,
    } as unknown as Awaited<ReturnType<typeof snapdom>>);

    await captureElementSegmentedPngBase64(document.createElement('div'), vi.fn());

    const scale = toCanvas.mock.calls[0]?.[0].dpr;
    const canvas = stitched[0];
    if (scale === undefined || canvas === undefined) throw new Error('Missing stitched capture');
    return { scale, canvas: { width: canvas.width, height: canvas.height } };
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps the device pixel ratio when the stitched canvas fits the budget', async () => {
    const info = vi.spyOn(shareLog, 'info');
    expect(await stitchedCaptureOf(390, 4_000, 3)).toEqual({
      scale: 3,
      canvas: { width: 1170, height: 12_000 },
    });
    expect(info).not.toHaveBeenCalled();
  });

  it('keeps an exact fit of the budget at the requested ratio', async () => {
    expect((await stitchedCaptureOf(4096, 4096, 1)).scale).toBe(1);
  });

  it.each([
    [4_000, 5_000, 3],
    [8_192, 8_192, 1],
    [390, 43_100, 3],
  ])(
    'reduces the DPR of a %i × %i export at DPR %i to the canvas budget and logs its canvas',
    async (width, height, dpr) => {
      const info = vi.spyOn(shareLog, 'info');
      const { scale, canvas } = await stitchedCaptureOf(width, height, dpr);
      expect(scale).toBeLessThan(dpr);
      const pixels = canvas.width * canvas.height;
      expect(pixels).toBeLessThanOrEqual(MAX_CAPTURE_CANVAS_PIXELS);
      // Within about one row and one column of the budget: the reduction is not more than needed.
      expect(pixels).toBeGreaterThan(MAX_CAPTURE_CANVAS_PIXELS - canvas.width - canvas.height);
      expect(info).toHaveBeenCalledWith('Capture DPR reduced to fit the canvas pixel budget', {
        cssWidth: width,
        cssHeight: height,
        requestedScale: dpr,
        scale,
        canvasWidth: canvas.width,
        canvasHeight: canvas.height,
        budget: MAX_CAPTURE_CANVAS_PIXELS,
      });
    },
  );
});
