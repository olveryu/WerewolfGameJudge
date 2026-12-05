#!/usr/bin/env node
/**
 * A reward new to the catalog has no still yet, and the web bundle fails fast at start-up on any
 * catalog id without one (`rewardStills.ts`), so the bench that bakes it could never load.
 * Before the bake's build, this copies an existing still of the same kind to every seat flair
 * and seat entrance in the catalog that lacks its file, whichever targets the run bakes. The
 * workflow deletes every still after the build, so stand-ins never reach the artifact.
 * Reads the catalog through Node's own TypeScript type stripping (`catalog.ts` imports nothing).
 * Usage: node scripts/reward-thumbs/stand-in-new-stills.mjs
 */
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { SEAT_ANIMATION_IDS, SEAT_FLAIR_IDS } =
  await import('../../packages/game-engine/src/product/rewards/catalog.ts');

const STILLS = fileURLToPath(new URL('../../assets/reward-thumbs', import.meta.url));
const IDS = { seatFlair: SEAT_FLAIR_IDS, seatAnimation: SEAT_ANIMATION_IDS };

for (const [kind, ids] of Object.entries(IDS)) {
  const dir = path.join(STILLS, kind);
  const donor = readdirSync(dir).find((name) => name.endsWith('.webp'));
  if (donor === undefined) throw new Error(`[reward-thumbs] no ${kind} still to stand in`);
  for (const id of ids) {
    const file = path.join(dir, `${id}.webp`);
    if (existsSync(file)) continue;
    copyFileSync(path.join(dir, donor), file);
    console.log(`[reward-thumbs] ${kind}:${id}: stand-in still for the build (${donor})`);
  }
}
