#!/usr/bin/env node
/**
 * A reward new to the catalog has no still yet, and the web bundle fails fast at start-up on any
 * catalog id without one (`rewardStills.ts`), so the bench that bakes it could never load.
 * Before the bake's build, this copies an existing still to every reward in the catalog that
 * lacks its file, whichever targets the run bakes: one of the same kind, or of any kind for a
 * kind with no still yet. The workflow deletes every still after the build, so stand-ins never
 * reach the artifact.
 * Reads the catalog through Node's own TypeScript type stripping (`catalog.ts` imports nothing).
 * Usage: node scripts/reward-thumbs/stand-in-new-stills.mjs
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { FRAME_IDS, PET_IDS, SEAT_ANIMATION_IDS, SEAT_FLAIR_IDS } =
  await import('../../packages/game-engine/src/product/rewards/catalog.ts');

const STILLS = fileURLToPath(new URL('../../assets/reward-thumbs', import.meta.url));
const IDS = {
  frame: FRAME_IDS,
  seatFlair: SEAT_FLAIR_IDS,
  seatAnimation: SEAT_ANIMATION_IDS,
  pet: PET_IDS,
};

/** Every committed still, as paths, by kind (a kind with no folder yet has none). */
function stillsOf(kind) {
  const dir = path.join(STILLS, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.webp'))
    .map((name) => path.join(dir, name));
}

const anyStill = Object.keys(IDS).flatMap(stillsOf)[0];
if (anyStill === undefined) throw new Error('[reward-thumbs] no still at all to stand in');

for (const [kind, ids] of Object.entries(IDS)) {
  const dir = path.join(STILLS, kind);
  const donor = stillsOf(kind)[0] ?? anyStill;
  mkdirSync(dir, { recursive: true });
  for (const id of ids) {
    const file = path.join(dir, `${id}.webp`);
    if (existsSync(file)) continue;
    copyFileSync(donor, file);
    console.log(`[reward-thumbs] ${kind}:${id}: stand-in still for the build (${donor})`);
  }
}
