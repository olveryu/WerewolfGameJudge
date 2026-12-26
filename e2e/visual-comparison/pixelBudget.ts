/**
 * Shared by screenshot settling, local comparisons and the CI file gate.
 * In Playwright's YIQ metric 0.008 admits a neutral 2/255 raster shift but not 3/255.
 * Never grant an area allowance: a single above-threshold pixel outside AA fails.
 */
export const PIXEL_BUDGET = { threshold: 0.008, maxDiffPixels: 0 } as const;
