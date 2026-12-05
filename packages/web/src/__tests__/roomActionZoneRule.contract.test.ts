/**
 * Contract test: where a key stands and how heavy it is are decided by the shared action zone
 * alone (docs/room-action-zone-design.md §4.3, §4.9; rule v3 contract 1 and 9).
 *
 * A game declares what an action is — its standing, its confirmation, and, through the one shared
 * constructor per lookup concept, its slot. It never names a zone role, never arranges a row and
 * never writes a slot itself, so no game carries an `if` about position, weight or layout. ESLint
 * holds the slot factories to their constructors (eslint.config.mjs, LOOKUP_SLOT_BUILDERS); this
 * test holds the game sources to the vocabulary of the zone.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC_DIR = join(import.meta.dirname, '..');
const GAMES_DIR = join(SRC_DIR, 'games');

/** The zone's own layout vocabulary: only `features/room` speaks it. */
const ZONE_LAYOUT_VOCABULARY = [
  /\bRoomZoneKeyRole\b/,
  /\barrangeZoneRows\b/,
  /\bROLE_OF_STANDING\b/,
  /\bKEY_VARIANTS\b/,
  /['"]danger-entry['"]/,
  /\broomLookupSlot\b/,
  /\bslot\s*:/,
  /\.slot\b/,
  /data-span/,
];

function productionSources(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      return entry === '__tests__' ? [] : productionSources(fullPath);
    }
    if (!/\.tsx?$/.test(entry) || /\.test\.tsx?$/.test(entry)) return [];
    return [fullPath];
  });
}

describe('room action zone rule contract', () => {
  it('keeps every game room out of the zone’s position, weight and layout vocabulary', () => {
    const roomSources = readdirSync(GAMES_DIR)
      .map((game) => join(GAMES_DIR, game, 'room'))
      .filter((dir) => existsSync(dir))
      .flatMap(productionSources);
    expect(roomSources.length).toBeGreaterThan(0);
    const violations = roomSources.flatMap((file) => {
      const source = readFileSync(file, 'utf-8');
      return ZONE_LAYOUT_VOCABULARY.filter((pattern) => pattern.test(source)).map(
        (pattern) => `${relative(SRC_DIR, file)}: ${pattern}`,
      );
    });
    expect(violations).toEqual([]);
  });
});
