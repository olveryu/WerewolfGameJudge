/**
 * The game picker's box pictures (scripts/game-box/README.md): one rendered board-game box per
 * game type (`GameModePresentation.boxArt`) and per entry box (`main`, `mini`), cut off its studio
 * background, each at the widths `scripts/game-box/export.py` writes, with the cut picture's size
 * from the export's `sizes.json`, so a box keeps its place on its shelf before it loads.
 */
import { z } from 'zod';

import exportedSizes from '@/assets/game-box/sizes.json';

const files = import.meta.glob<string>('../../../assets/game-box/*.webp', {
  eager: true,
  import: 'default',
});

/** The widths each picture is exported at (px). */
const GAME_BOX_ART_WIDTHS = [440, 880] as const;

const SIZES = z
  .record(z.string(), z.tuple([z.number().int().positive(), z.number().int().positive()]))
  .parse(exportedSizes);

export interface GameBoxArt {
  readonly id: string;
  /** The smallest width, for a browser without `srcset`. */
  readonly src: string;
  readonly srcSet: string;
  /** The cut picture's size (px): its proportions on the shelf. */
  readonly width: number;
  readonly height: number;
}

function urlOf(id: string, width: number): string {
  const url = files[`../../../assets/game-box/${id}-${width}.webp`];
  if (url === undefined) {
    throw new Error(`[FAIL-FAST] Missing game box art assets/game-box/${id}-${width}.webp`);
  }
  return url;
}

/** The box picture `id` (a game type, or `main` / `mini`); a picture not exported fails fast. */
export function gameBoxArt(id: string): GameBoxArt {
  const size = SIZES[id];
  if (size === undefined) {
    throw new Error(`[FAIL-FAST] Missing game box art size ${id} in assets/game-box/sizes.json`);
  }
  const [width, height] = size;
  return {
    id,
    src: urlOf(id, GAME_BOX_ART_WIDTHS[0]),
    srcSet: GAME_BOX_ART_WIDTHS.map((w) => `${urlOf(id, w)} ${w}w`).join(', '),
    width,
    height,
  };
}
