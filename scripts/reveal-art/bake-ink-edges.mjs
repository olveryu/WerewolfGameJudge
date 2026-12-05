#!/usr/bin/env node
/**
 * Bakes the identity reveal's two frayed ink discs (see README.md「墨晕边缘」):
 *
 * - `bloom.webp`: the white disc the line art blooms through (luminance mask: white keeps).
 * - `hole.webp`: the black disc the closing ink leaves open (luminance mask: black cuts).
 *
 * Each is the approved v6 frayed circle (an feTurbulence displacement, then a blur) rendered once
 * by Chromium at the circle's own place in the reveal's 390×780 drawing space, so the noise is the
 * one v6 drew; the reveal scales the picture instead of running the filter every frame. These
 * circles reach past the screen by design, and iOS WebKit did not paint them at all with the live
 * filter at DPR 3 (the whole ink layer turned solid; README.md「墨晕边缘」).
 *
 *   node scripts/reveal-art/bake-ink-edges.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { chromium } from '@playwright/test';
import sharp from 'sharp';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'packages/web/src/assets/reveal/ink');

/**
 * The discs, their place and the baked size: one source with the reveal, which reads the same file
 * for where to draw each picture (`focus`, `reach`). `reach` is the half side of the baked square in
 * drawing units: the radius plus the largest displacement (half its scale) and three blur
 * deviations, rounded up. `size` is the baked side in pixels (about 1.7 px per unit at most).
 */
const SPEC = JSON.parse(readFileSync(path.join(OUT, 'inkEdges.json'), 'utf-8'));
const FOCUS = SPEC.focus;
const SIZE = SPEC.size;

function discSvg({ fill, radius, reach, turbulence, displacement, blur }) {
  const x = FOCUS.x - reach;
  const y = FOCUS.y - reach;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${2 * reach} ${2 * reach}" width="100%" height="100%">
  <filter id="edge" x="-30%" y="-30%" width="160%" height="160%">
    <feTurbulence type="fractalNoise" baseFrequency="${turbulence.baseFrequency}" numOctaves="${turbulence.numOctaves}" seed="${turbulence.seed}" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="${displacement}" xChannelSelector="R" yChannelSelector="G" result="frayed"/>
    <feGaussianBlur in="frayed" stdDeviation="${blur}"/>
  </filter>
  <circle cx="${FOCUS.x}" cy="${FOCUS.y}" r="${radius}" fill="${fill}" filter="url(#edge)"/>
</svg>`;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: SIZE / 2, height: SIZE / 2 },
    deviceScaleFactor: 2,
  });
  for (const [name, disc] of Object.entries(SPEC.discs)) {
    await page.setContent(
      `<!doctype html><style>html,body{margin:0;width:100%;height:100%;background:transparent}</style>${discSvg(disc)}`,
    );
    const png = await page.screenshot({ omitBackground: true, type: 'png' });
    const file = path.join(OUT, `${name}.webp`);
    const { width, height } = await sharp(png).metadata();
    if (width !== SIZE || height !== SIZE) {
      throw new Error(`[bake-ink-edges] ${name}: ${width}×${height}, expected ${SIZE}×${SIZE}`);
    }
    await sharp(png).webp({ lossless: true, effort: 6 }).toFile(file);
    console.log(`[bake-ink-edges] ${path.relative(ROOT, file)}`);
  }
} finally {
  await browser.close();
}
