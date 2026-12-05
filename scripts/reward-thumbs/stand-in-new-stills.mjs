#!/usr/bin/env node
/**
 * A reward new to the catalog has no still yet, and the web bundle fails fast at start-up on a
 * catalog id without one (`rewardStills.ts`), so the bench that bakes it could never load.
 * Before the bake's build, this copies an existing still of the same kind to every target that
 * lacks its file. The workflow deletes every still after the build, so stand-ins never reach the
 * artifact; the bake writes the real ones.
 * Usage: node scripts/reward-thumbs/stand-in-new-stills.mjs "<kind>:<id>,<kind>:<id>,..."
 */
import { copyFileSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';

const STILLS = path.resolve('assets/reward-thumbs');
const KINDS = new Set(['seatFlair', 'seatAnimation']);

const targets = (process.argv[2] ?? '').split(',').filter((target) => target !== '');
for (const target of targets) {
  const [kind, id] = target.split(':');
  if (kind === undefined || id === undefined || !KINDS.has(kind)) {
    throw new Error(`[reward-thumbs] bad target "${target}"`);
  }
  const file = path.join(STILLS, kind, `${id}.webp`);
  if (existsSync(file)) continue;
  const donor = readdirSync(path.join(STILLS, kind)).find((name) => name.endsWith('.webp'));
  if (donor === undefined) throw new Error(`[reward-thumbs] no ${kind} still to stand in`);
  copyFileSync(path.join(STILLS, kind, donor), file);
  console.log(`[reward-thumbs] ${target}: stand-in still for the build (${donor})`);
}
