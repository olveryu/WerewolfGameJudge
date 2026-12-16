/**
 * The ink mythic collection (`mythic-six/design.md` §9–§12): fourteen six-piece sets whose avatar
 * frame, seat flair, seat pet and seat entrance are painted bitmaps cut out of generated ink art
 * (`scripts/mythic-ink/`). One definition per set; the frame, flair, pet and entrance factories
 * build every set from it, so the sets share one implementation.
 */
import type {
  AvatarId,
  FlairId,
  FrameId,
  PetId,
  SeatAnimationId,
} from '@game-judge/game-engine/product/rewards';

import { INK_COLLECTION_COLORS, type InkSetId } from '@/config/mythicVisual';

import bitmapSizes from '../assets/mythic/sizes.json';

/** How the entrance's ink shadow leaves the avatar: sliding, swelling, or opening from the centre. */
type InkEclipseMotion = 'slide' | 'split' | 'doors';

/** A point in the frame's viewBox (`-8 -8 116 116`; the avatar spans 0–100). */
export interface FramePoint {
  x: number;
  y: number;
}

interface InkSetDefinition {
  id: InkSetId & AvatarId;
  frame: FrameId;
  flair: FlairId;
  pet: PetId;
  entrance: SeatAnimationId;
  eclipse: InkEclipseMotion;
  /** Glow points on the frame artwork, lit one after another over the loop. */
  lights: readonly FramePoint[];
}

const INK_SETS = [
  {
    id: 'moonWolfSire',
    frame: 'wolfboneMoon',
    flair: 'packHowl',
    pet: 'moonPup',
    entrance: 'fullMoonArrival',
    eclipse: 'slide',
    // The six moon-phase studs on the side bars (re-marked on the fit frame, 2026-12-05).
    lights: [
      { x: -1.5, y: 31.6 },
      { x: -1.5, y: 47.7 },
      { x: -1.5, y: 63.9 },
      { x: 100.9, y: 63.9 },
      { x: 100.9, y: 47.7 },
      { x: 100.9, y: 31.6 },
    ],
  },
  {
    id: 'soulFerrier',
    frame: 'spiderLilyWreath',
    flair: 'netherFerry',
    pet: 'soulLantern',
    entrance: 'ferryArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'duatJudge',
    frame: 'scaleGate',
    flair: 'featherScales',
    pet: 'sacredScarab',
    entrance: 'duatGateArrival',
    eclipse: 'split',
    lights: [],
  },
  {
    id: 'candleMoth',
    frame: 'mothWing',
    flair: 'candleCircle',
    pet: 'candleMothling',
    entrance: 'cocoonArrival',
    eclipse: 'split',
    lights: [],
  },
  {
    id: 'puppetMaster',
    frame: 'theatreCurtain',
    flair: 'stagePuppet',
    pet: 'porcelainDoll',
    entrance: 'curtainArrival',
    eclipse: 'split',
    lights: [],
  },
  {
    id: 'belltowerWarden',
    frame: 'belfryArch',
    flair: 'twelveChimes',
    pet: 'bellSprite',
    entrance: 'nightbellArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'plagueDoctor',
    frame: 'ravenBeakSatchel',
    flair: 'herbCenser',
    pet: 'apothecaryMouse',
    entrance: 'housecallArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'antlerKing',
    frame: 'deadwoodAntlers',
    flair: 'mapleFall',
    pet: 'mossFawn',
    entrance: 'forestKingArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'auroraWayfarer',
    frame: 'auroraIceSilver',
    flair: 'auroraSnowridge',
    pet: 'silverStoat',
    entrance: 'auroraVeilArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'emberforgedSmith',
    frame: 'forgeRivetFrame',
    flair: 'emberAnvil',
    pet: 'cinderTortoise',
    entrance: 'furnaceGateArrival',
    eclipse: 'doors',
    lights: [],
  },
  {
    id: 'nightSovereign',
    frame: 'eternalCrown',
    flair: 'nightSanctum',
    pet: 'fateDecree',
    entrance: 'throneArrival',
    eclipse: 'split',
    lights: [],
  },
  {
    id: 'fateWeaver',
    frame: 'celestialLoom',
    flair: 'starWeave',
    pet: 'fateReweave',
    entrance: 'wovenArrival',
    eclipse: 'split',
    lights: [],
  },
  {
    id: 'tidePriestess',
    frame: 'coralTide',
    flair: 'moonTides',
    pet: 'oceanPearl',
    entrance: 'tidalArrival',
    eclipse: 'slide',
    lights: [],
  },
  {
    id: 'inkImmortal',
    frame: 'inkLandscape',
    flair: 'paintedMountains',
    pet: 'unfoldLandscape',
    entrance: 'inkArrival',
    eclipse: 'split',
    lights: [],
  },
] as const satisfies readonly InkSetDefinition[];

export type InkSet = (typeof INK_SETS)[number];

/** Sets whose shadow opens at the seam ship it as two halves (`scripts/mythic-ink/sets.py` DOOR_ECLIPSE). */
type DoorSetId = Extract<InkSet, { eclipse: 'doors' }>['id'];
/** The eclipse bitmaps of set `S`; a set not known at compile time gets none. */
type InkEclipsePart<S extends InkSetId> = [S] extends [DoorSetId]
  ? 'eclipseLeft' | 'eclipseRight'
  : [S] extends [Exclude<InkSetId, DoorSetId>]
    ? 'eclipse'
    : never;
/** The shipped bitmaps of set `S`; `glow` is the frame's baked halo. */
export type InkPart<S extends InkSetId = InkSetId> =
  'frame' | 'glow' | 'flair' | 'pet' | InkEclipsePart<S>;

// `?no-inline`: each bitmap stays its own file, fetched when a seat shows it.
const bitmapFiles = import.meta.glob<string>('../assets/mythic/*/*.webp', {
  eager: true,
  import: 'default',
  query: '?no-inline',
});

/** `[width, height]` in px of every shipped bitmap, written by `scripts/mythic-ink/export.py`. */
const SIZES: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>> = bitmapSizes;

export interface InkBitmap {
  src: string;
  /** Height over width. */
  aspect: number;
}

const BITMAPS: ReadonlyMap<string, InkBitmap> = (() => {
  const bitmaps = new Map<string, InkBitmap>();
  for (const [path, src] of Object.entries(bitmapFiles)) {
    const [setId, file] = path.split('/').slice(-2);
    const part = file?.slice(0, -'.webp'.length);
    const size = setId === undefined || part === undefined ? undefined : SIZES[setId]?.[part];
    const [width, height] = size ?? [];
    if (width === undefined || height === undefined) {
      throw new Error(`[FAIL-FAST] Ink bitmap ${path} has no size in assets/mythic/sizes.json`);
    }
    bitmaps.set(`${setId}/${part}`, { src, aspect: height / width });
  }
  return bitmaps;
})();

/** A set's bitmap; the part type only admits the eclipse bitmaps that set ships. */
export function inkBitmap<S extends InkSetId>(setId: S, part: InkPart<S>): InkBitmap {
  const bitmap = BITMAPS.get(`${setId}/${part}`);
  if (bitmap === undefined) {
    throw new Error(`[FAIL-FAST] Missing ink bitmap assets/mythic/${setId}/${part}.webp`);
  }
  return bitmap;
}

export function inkColors(setId: InkSetId) {
  return INK_COLLECTION_COLORS[setId];
}

function setBy(predicate: (set: InkSet) => boolean, what: string): InkSet {
  const set = INK_SETS.find(predicate);
  if (set === undefined) throw new Error(`[FAIL-FAST] No ink set has ${what}`);
  return set;
}

export const inkSetOfFrame = (id: FrameId) => setBy((set) => set.frame === id, `frame "${id}"`);
export const inkSetOfFlair = (id: FlairId) => setBy((set) => set.flair === id, `flair "${id}"`);
export const inkSetOfPet = (id: PetId) => setBy((set) => set.pet === id, `pet "${id}"`);
export const inkSetOfEntrance = (id: SeatAnimationId) =>
  setBy((set) => set.entrance === id, `entrance "${id}"`);
