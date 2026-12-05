/**
 * The identity reveal's art: the ink line art the bloom draws and the scene behind the dealt card.
 *
 * The globs keep only URL strings in the bundle; the bytes load on demand (the room preload warms
 * the public board's art). Line art lives at `assets/reveal/lineart/<gameType>/<assetId>.webp` (an
 * alpha-only ink mask: CSS colours it with `--reveal-ink`; a drawn figure may be `.svg`), backgrounds at
 * `assets/reveal/bg/<backgroundId>.webp`, and the dealt card's 1024px portraits at
 * `assets/reveal/portrait/<gameType>/<assetId>.webp` (the card is the one place a portrait fills a
 * phone screen's height; every other surface keeps the 512px `assets/avatars/web` set). Each game's
 * `assets/revealArt.ts` resolves every identity it can show when it loads, so a missing file throws
 * on start-up, not in a player's reveal.
 */
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import type { RolePortraitImage } from '@/components/RolePortrait';

import inkBloomUrl from '../../../../assets/reveal/ink/bloom.webp';
import inkHoleUrl from '../../../../assets/reveal/ink/hole.webp';
import INK_EDGE_BAKE from '../../../../assets/reveal/ink/inkEdges.json';

/** One reveal image, with the game and asset it belongs to for the failure log. */
export interface RevealAssetImage {
  readonly gameType: GameType;
  readonly assetId: string;
  readonly url: string;
}

/** What one identity's reveal draws: the line art and the card's background scene. */
export interface RevealArt {
  readonly lineart: RevealAssetImage;
  readonly background: RevealAssetImage;
}

const lineartFiles = import.meta.glob<string>('../../../../assets/reveal/lineart/*/*.{webp,svg}', {
  eager: true,
  import: 'default',
});

const backgroundFiles = import.meta.glob<string>('../../../../assets/reveal/bg/*.webp', {
  eager: true,
  import: 'default',
});

const portraitFiles = import.meta.glob<string>('../../../../assets/reveal/portrait/*/*.webp', {
  eager: true,
  import: 'default',
});

/** URL by the path's last `segments` parts without the extension (`werewolf/seer`, `wolf`). */
function indexBySuffix(
  files: Record<string, string>,
  segments: number,
): ReadonlyMap<string, string> {
  const byKey = new Map<string, string>();
  for (const [path, url] of Object.entries(files)) {
    byKey.set(
      path
        .split('/')
        .slice(-segments)
        .join('/')
        .replace(/\.[a-z]+$/, ''),
      url,
    );
  }
  return byKey;
}

const LINEART_URLS = indexBySuffix(lineartFiles, 2);
const BACKGROUND_URLS = indexBySuffix(backgroundFiles, 1);
const PORTRAIT_URLS = indexBySuffix(portraitFiles, 2);

/** One shown identity's line art; a game with no file for it is a broken asset set. */
export function getRevealLineart(gameType: GameType, shownRoleId: string): RevealAssetImage {
  const url = LINEART_URLS.get(`${gameType}/${shownRoleId}`);
  if (url === undefined) {
    throw new Error(
      `[FAIL-FAST] Missing reveal line art assets/reveal/lineart/${gameType}/${shownRoleId}`,
    );
  }
  return { gameType, assetId: shownRoleId, url };
}

/** One card background scene, drawn for `gameType`; a missing file is a broken asset set. */
export function getRevealBackground(gameType: GameType, backgroundId: string): RevealAssetImage {
  const url = BACKGROUND_URLS.get(backgroundId);
  if (url === undefined) {
    throw new Error(`[FAIL-FAST] Missing reveal background assets/reveal/bg/${backgroundId}.webp`);
  }
  return { gameType, assetId: backgroundId, url };
}

/**
 * One shown identity's portrait on the dealt card, at 1024px; a game with no file for it is a
 * broken asset set. It is the same painting as the identity's 512px portrait.
 */
export function getRevealPortrait(gameType: GameType, shownRoleId: string): RolePortraitImage {
  const url = PORTRAIT_URLS.get(`${gameType}/${shownRoleId}`);
  if (url === undefined) {
    throw new Error(
      `[FAIL-FAST] Missing reveal portrait assets/reveal/portrait/${gameType}/${shownRoleId}.webp`,
    );
  }
  return { gameType, roleId: shownRoleId, url };
}

/** The ink's two frayed discs: the bloom the line art shows through, the hole the ink closes on. */
export type InkDiscId = 'bloom' | 'hole';

/**
 * Every reveal's frayed ink discs, baked once (`scripts/reveal-art/bake-ink-edges.mjs`): the
 * picture and its square's half side in the ink's drawing space, centred on `INK_FOCUS`.
 */
export const REVEAL_INK_EDGES: Readonly<Record<InkDiscId, { url: string; reach: number }>> = {
  bloom: { url: inkBloomUrl, reach: INK_EDGE_BAKE.discs.bloom.reach },
  hole: { url: inkHoleUrl, reach: INK_EDGE_BAKE.discs.hole.reach },
};

/** Where the ink blooms and closes in its drawing space (the bake drew both discs about it). */
export const INK_FOCUS = INK_EDGE_BAKE.focus;

/**
 * The distinct URLs a set of reveals draws (line art, backgrounds, the dealt cards' portraits and
 * the shared ink discs), for the room preload. A game whose cards carry no portrait (undercover's
 * word card) passes none.
 */
export function toRevealArtUrls(
  arts: readonly RevealArt[],
  portraits: readonly RolePortraitImage[],
): readonly string[] {
  return [
    ...new Set([
      ...arts.flatMap((art) => [art.lineart.url, art.background.url]),
      ...portraits.map((portrait) => portrait.url),
      REVEAL_INK_EDGES.bloom.url,
      REVEAL_INK_EDGES.hole.url,
    ]),
  ];
}
