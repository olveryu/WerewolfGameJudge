import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';

const id = z.string().regex(/^[a-zA-Z0-9_-]+$/);
const seat = z.int().nonnegative().nullable();
export const evidenceState = z.strictObject({
  provider: id,
  group: id,
  scene: id,
  recipe: id,
  recipeVersion: z.int().positive(),
  checkpoint: id,
  actor: id,
  seat,
  targetSeat: seat,
  project: id,
  width: z.int().positive(),
  height: z.int().positive(),
  textPercent: z.int().positive(),
});

const capture = z.strictObject({
  kind: z.enum(['offline', 'live']),
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  inputDigest: z.hash('sha256'),
  environmentDigest: z.hash('sha256'),
});
const side = z.strictObject({
  state: evidenceState,
  source: z.union([
    capture,
    z.strictObject({
      kind: z.enum(['historical', 'mock', 'baseline', 'candidate']),
      reference: id,
    }),
  ]),
});
const pair = z.strictObject({
  version: z.literal(1),
  purpose: z.enum(['proposal', 'archive', 'progression', 'revision', 'regression']),
  left: side,
  right: side,
});

/** Validate declared provenance and pairing, not artifact authenticity or approval. */
export function readEvidencePair(input) {
  const result = pair.parse(input);
  const { left, right, purpose } = result;
  const a = left.source;
  const b = right.source;
  const progression = purpose === 'progression';
  const { checkpoint: from, ...before } = left.state;
  const { checkpoint: to, ...after } = right.state;
  if (!isDeepStrictEqual(before, after) || (progression ? from === to : from !== to))
    throw new Error(`[visual-evidence] ${purpose}: incompatible business keys`);

  if (purpose === 'proposal') {
    if (!['historical', 'offline', 'live'].includes(a.kind) || b.kind !== 'mock')
      throw new Error('[visual-evidence] proposal requires an original and a mock');
  } else if (purpose === 'archive') {
    if (a.kind !== 'historical' || b.kind !== 'historical' || a.reference === b.reference)
      throw new Error('[visual-evidence] archive requires distinct historical references');
  } else if (purpose === 'regression') {
    if (a.kind !== 'baseline' || b.kind !== 'candidate')
      throw new Error('[visual-evidence] regression requires a baseline and a candidate');
  } else {
    if (!('revision' in a && 'revision' in b) || a.kind !== b.kind)
      throw new Error(`[visual-evidence] ${purpose}: expected two offline or two live captures`);
    if (a.environmentDigest !== b.environmentDigest)
      throw new Error('[visual-evidence] rendering environments differ');
    const sameInput = a.revision === b.revision && a.inputDigest === b.inputDigest;
    if (progression !== sameInput)
      throw new Error(`[visual-evidence] ${purpose}: incompatible source revisions or inputs`);
  }
  return result;
}

if (import.meta.main) {
  const [file, ...extra] = process.argv.slice(2);
  if (!file || extra.length) throw new Error('Usage: node scripts/visual-evidence.mjs PAIR.json');
  console.log(JSON.stringify(readEvidencePair(JSON.parse(readFileSync(file, 'utf8')))));
}
