#!/usr/bin/env node
/**
 * DrawGuess pinyin-hint audit: read-only check to run before every manual DrawGuess approval batch.
 *
 *   node scripts/drawguess-hint-audit.mjs <words.json>
 *
 * <words.json> is a JSON array of words, or of `{ "word": "…", "storedInitials": "…" }` objects
 * (for example a read-only D1 export; `storedInitials` is optional and only compared).
 * Prints a JSON report to stdout: every word's derived hint, the characters whose readings would
 * give different hint letters (words already in DRAWGUESS_READING_OVERRIDES are not flagged),
 * mismatches against `storedInitials`, and the words whose hint cannot be derived.
 * Exits non-zero when any word's hint cannot be derived.
 *
 * The hint rule is loaded from the worker source (`games/drawguess/pinyinInitials.ts`), so this
 * script and word dealing derive the same letters. It never writes D1 or calls admin endpoints.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createViteServer } from 'vitest/node';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PINYIN_MODULE = '/packages/api-worker/src/games/drawguess/pinyinInitials.ts';

/** Accepts `["词", …]` or `[{ word, storedInitials? }, …]`; anything else is an input error. */
export function parseAuditInput(value) {
  if (!Array.isArray(value)) throw new Error('drawguess-hint-audit: input must be a JSON array');
  return value.map((entry, index) => {
    if (typeof entry === 'string') return { word: entry, storedInitials: null };
    if (
      entry !== null &&
      typeof entry === 'object' &&
      typeof entry.word === 'string' &&
      (entry.storedInitials === undefined || typeof entry.storedInitials === 'string')
    )
      return { word: entry.word, storedInitials: entry.storedInitials ?? null };
    throw new Error(`drawguess-hint-audit: entry ${index} is neither a word nor { word }`);
  });
}

/**
 * Audits words with the worker's hint module. Only a hint that cannot be derived is collected;
 * any other error (for example a malformed word) is a broken input and propagates.
 */
export function auditDrawGuessHints(entries, hints) {
  const report = {
    total: entries.length,
    words: [],
    ambiguous: [],
    mismatches: [],
    underivable: [],
  };
  for (const { word, storedInitials } of entries) {
    let initials;
    try {
      initials = hints.toPinyinInitials(word);
    } catch (error) {
      if (!(error instanceof hints.DrawGuessPinyinInitialsError)) throw error;
      report.underivable.push({ word, reason: error.reason, message: error.message });
      continue;
    }
    const ambiguities = hints.listHintAmbiguities(word);
    report.words.push({ word, initials, ambiguities });
    if (ambiguities.length > 0) report.ambiguous.push({ word, initials, ambiguities });
    if (storedInitials !== null && storedInitials !== initials)
      report.mismatches.push({ word, storedInitials, initials });
  }
  return report;
}

async function loadHintModule() {
  const server = await createViteServer({
    root: ROOT,
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  return { server, hints: await server.ssrLoadModule(PINYIN_MODULE) };
}

async function main() {
  const [inputPath] = process.argv.slice(2);
  if (inputPath === undefined) {
    process.stderr.write('usage: node scripts/drawguess-hint-audit.mjs <words.json>\n');
    process.exitCode = 2;
    return;
  }
  const entries = parseAuditInput(JSON.parse(readFileSync(inputPath, 'utf8')));
  const { server, hints } = await loadHintModule();
  try {
    const report = auditDrawGuessHints(entries, hints);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.underivable.length > 0) {
      process.stderr.write(
        `drawguess-hint-audit: ${report.underivable.length} word(s) have no derivable hint\n`,
      );
      process.exitCode = 1;
    }
  } finally {
    await server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
