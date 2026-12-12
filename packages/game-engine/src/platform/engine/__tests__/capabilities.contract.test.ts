/** Game capabilities contract: `GameEngineCapabilities` in each game's
 * engine definition is the single declaration source for the chassis
 * capability switches. This contract welds every declaration to the
 * wiring it claims, so a game that declares a capability it never
 * hooked up — or hooks one up without declaring it — fails here
 * naming the game and the switch.
 *
 * Welds used, per switch:
 * - `botsAndTakeover`, `hostConfig`, `botBulkViewing`,
 *   `stageDeadline`, `audioOrchestration`, `gallery`: a marker string
 *   that only exists in the game's non-test engine source when the
 *   platform wiring is present (the shared seating command, the
 *   per-game config/scaffold commands, the phase expiry guard call,
 *   the audio machinery, the gallery flow). The stageDeadline marker
 *   is the guard call itself, not the `deadlineAt` field name: the
 *   settle countdown skeleton (E-3) also names its arm field
 *   `deadlineAt`, and fibking / undercover — stageDeadline false —
 *   never touch either, so the field name alone would not
 *   discriminate this capability.
 * - `identityViewing`: the per-game protocol scenario suite
 *   (`identityViewingProtocol.contract.test.ts`) exists exactly for
 *   the games that declare it; those suites pin the behavior itself.
 * - `wordLibrary`: the registration registry lists a word-supply
 *   workflow export exactly for the games that declare it, and the
 *   game's config schema carries the shared `ADULT_WORDS_FIELD` spec
 *   object itself (no game restates the adult-words setting).
 * - `nightPhase`: the declared set is pinned by the value table
 *   below and by the dedicated test in `contracts.test.ts`.
 * - `revealAnimation`: its wiring is the client role-card layer,
 *   which has no uniform engine-layer signal (the engine-side
 *   `revealEffect` seat-profile field also exists in games without
 *   role cards), so the wiring weld lives in the client-layer
 *   contract: `Game capabilities: client wiring matches the engine
 *   declaration` in the root `contracts/architecture.contract.test.ts`
 *   pins each declaration against `IdentityRevealDialog` consumption
 *   in that game's client source. The value table below still pins
 *   the declared values themselves.
 *
 * The value table is deliberate: flipping a declaration means
 * updating the expected row here in the same change.
 */

import fs from 'node:fs';
import path from 'node:path';

import { GAME_ENGINE_CATALOG } from '../../../games/catalog';
import { GAME_REGISTRY } from '../../../games/registry';
import {
  ADULT_WORDS_FIELD,
  DEFAULT_INCLUDES_ADULT_WORDS,
  type GameConfigSchema,
} from '../../config/configSchema';
import { parseConfig } from '../../config/parseConfig';
import { GAME_TYPES, type GameType } from '../../protocol/gameTypes';
import type { GameEngineCapabilities } from '../types';

const gamesDirectory = path.resolve(__dirname, '..', '..', '..', 'games');

const CAPABILITY_KEYS = [
  'nightPhase',
  'botsAndTakeover',
  'identityViewing',
  'revealAnimation',
  'stageDeadline',
  'audioOrchestration',
  'wordLibrary',
  'gallery',
  'hostConfig',
  'botBulkViewing',
] as const satisfies readonly (keyof GameEngineCapabilities)[];

/** Declared capabilities per game, verified against each game's wiring. */
const EXPECTED_CAPABILITIES: Readonly<Record<GameType, GameEngineCapabilities>> = {
  werewolf: {
    nightPhase: true,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  fibking: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  pictionary: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: true,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: true,
    hostConfig: true,
    botBulkViewing: false,
  },
  undercover: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  storyrelay: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: true,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: true,
    hostConfig: true,
    botBulkViewing: false,
  },
  drawguess: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: true,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  avalon: {
    nightPhase: true,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  spotmatch: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  secrethitler: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: true,
    revealAnimation: true,
    stageDeadline: true,
    audioOrchestration: true,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: true,
  },
  decrypto: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  toolbox: {
    nightPhase: false,
    botsAndTakeover: false,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: false,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
  drawbluff: {
    nightPhase: false,
    botsAndTakeover: true,
    identityViewing: false,
    revealAnimation: false,
    stageDeadline: false,
    audioOrchestration: false,
    wordLibrary: true,
    gallery: false,
    hostConfig: true,
    botBulkViewing: false,
  },
};

/** Concatenated non-test engine source of one game, with the
 * capabilities declaration block itself stripped — its key names
 * contain several weld markers (`audioOrchestration`, `gallery`) and
 * must not count as their own wiring evidence. */
function readGameSource(gameType: GameType): string {
  const chunks: string[] = [];
  const walk = (current: string): void => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== '__tests__') walk(entryPath);
      } else if (entry.name.endsWith('.ts')) {
        chunks.push(fs.readFileSync(entryPath, 'utf8'));
      }
    }
  };
  walk(path.join(gamesDirectory, gameType));
  return chunks.join('\n').replace(/capabilities:\s*\{[^}]*\}/, 'capabilities: {}');
}

const SOURCE_WELDS: readonly {
  readonly capability: keyof GameEngineCapabilities;
  readonly marker: (gameType: GameType) => string;
}[] = [
  { capability: 'botsAndTakeover', marker: () => 'room.seat.fillBots' },
  { capability: 'hostConfig', marker: (gameType) => `${gameType}.config.update` },
  {
    capability: 'botBulkViewing',
    marker: (gameType) => `${gameType}.bots.markAllBotsViewed`,
  },
  { capability: 'stageDeadline', marker: () => 'guardPhaseExpiry' },
  { capability: 'audioOrchestration', marker: () => 'audio' },
  { capability: 'gallery', marker: () => 'gallery' },
];

describe('game capabilities completeness', () => {
  it('declares exactly the canonical switch set, all boolean, for every game', () => {
    for (const gameType of GAME_TYPES) {
      const capabilities = GAME_ENGINE_CATALOG[gameType].capabilities;
      expect(Object.keys(capabilities).sort()).toEqual([...CAPABILITY_KEYS].sort());
      for (const key of CAPABILITY_KEYS) {
        expect(typeof capabilities[key]).toBe('boolean');
      }
    }
  });

  it('matches the verified declaration table for every game', () => {
    for (const gameType of GAME_TYPES) {
      expect({ ...GAME_ENGINE_CATALOG[gameType].capabilities }).toEqual(
        EXPECTED_CAPABILITIES[gameType],
      );
    }
  });
});

describe('game capabilities wiring welds', () => {
  for (const weld of SOURCE_WELDS) {
    it(`welds ${weld.capability} to the engine wiring of every game`, () => {
      for (const gameType of GAME_TYPES) {
        const declared = GAME_ENGINE_CATALOG[gameType].capabilities[weld.capability];
        const wired = readGameSource(gameType)
          .toLowerCase()
          .includes(weld.marker(gameType).toLowerCase());
        expect(declared).toBe(wired);
      }
    });
  }

  it('welds identityViewing to the per-game protocol scenario suites', () => {
    for (const gameType of GAME_TYPES) {
      const declared = GAME_ENGINE_CATALOG[gameType].capabilities.identityViewing;
      const suiteExists = fs.existsSync(
        path.join(
          gamesDirectory,
          gameType,
          '__tests__',
          'identityViewingProtocol.contract.test.ts',
        ),
      );
      expect(declared).toBe(suiteExists);
    }
  });

  it('welds wordLibrary to the registered word-supply workflows', () => {
    for (const gameType of GAME_TYPES) {
      const declared = GAME_ENGINE_CATALOG[gameType].capabilities.wordLibrary;
      const registered = GAME_REGISTRY[gameType].workerWorkflows.some((workflow) =>
        workflow.exportName.endsWith('WordSupplyWorkflow'),
      );
      expect(declared).toBe(registered);
    }
  });

  it('welds wordLibrary to the shared adult-words config field', async () => {
    expect(ADULT_WORDS_FIELD.isRemembered).toBe(true);
    expect(DEFAULT_INCLUDES_ADULT_WORDS).toBe(false);
    for (const gameType of GAME_TYPES) {
      const publicModule = (await import(path.join(gamesDirectory, gameType, 'public'))) as Record<
        string,
        unknown
      >;
      const schemas = Object.entries(publicModule)
        .filter(([name]) => name.endsWith('_CONFIG_SCHEMA'))
        .map(([, value]) => value as GameConfigSchema<Record<string, unknown>>);
      const fields = schemas.map((schema) => schema.fields as Record<string, unknown>);
      if (!GAME_ENGINE_CATALOG[gameType].capabilities.wordLibrary) {
        expect(
          fields.some((schemaFields) => 'includesAdultWords' in schemaFields),
          `${gameType} has no word library but declares includesAdultWords`,
        ).toBe(false);
        continue;
      }
      expect(schemas, `${gameType} exports exactly one config schema`).toHaveLength(1);
      const [schema] = schemas;
      expect(schema!.fields.includesAdultWords, gameType).toBe(ADULT_WORDS_FIELD);
      expect(schema!.defaults.includesAdultWords, gameType).toBe(false);
      const { includesAdultWords: _omitted, ...withoutAdultWords } = schema!.defaults;
      expect(() => parseConfig(schema!, withoutAdultWords, 'config'), gameType).toThrow(
        'config.includesAdultWords',
      );
    }
  });
});
