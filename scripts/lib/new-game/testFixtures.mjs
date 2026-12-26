import fs from 'node:fs';
import path from 'node:path';
import { FEATURE_KEYS, FEATURE_VALUES, deriveCapabilities } from './features.mjs';
import {
  FILE_CAPABILITY_GATES,
  generateNewGame as generateNewGameWithProfile,
} from './generate.mjs';
import { deriveGameNames, renderTemplateFile } from './render.mjs';
import { SCAFFOLD_ID_TOKENS } from './scaffoldIds.mjs';
export const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
export const DEFAULT_FEATURE_PROFILE = Object.freeze(
  Object.fromEntries(FEATURE_KEYS.map((key) => [key, FEATURE_VALUES[key][0]])),
);

/** An approved category list for word-library profiles; the generator never invents one. */
export const TEST_WORD_CATEGORIES = Object.freeze([
  { id: 'animals', name: '动物' },
  { id: 'objects', name: "物品'引号" },
]);

export function generateNewGame(options) {
  const features = options.features ?? DEFAULT_FEATURE_PROFILE;
  return generateNewGameWithProfile({
    ...options,
    features,
    wordCategories:
      options.wordCategories ?? (features.wordSupply === 'none' ? undefined : TEST_WORD_CATEGORIES),
  });
}

export const featureProfile = (overrides = {}) =>
  Object.freeze({ ...DEFAULT_FEATURE_PROFILE, ...overrides });

export const FEATURE_SCENARIOS = [
  { name: 'no optional features', features: featureProfile() },
  { name: 'private identities', features: featureProfile({ identity: 'private' }) },
  { name: 'narrated night actions', features: featureProfile({ night: 'narrated' }) },
  {
    name: 'non-night guided narration',
    features: featureProfile({ guidedNarration: 'narrated' }),
  },
  { name: 'stage deadlines', features: featureProfile({ stageDeadline: 'enabled' }) },
  { name: 'in-game word supply', features: featureProfile({ wordSupply: 'in-game' }) },
  {
    name: 'all declared features',
    features: featureProfile({
      identity: 'private',
      night: 'narrated',
      guidedNarration: 'narrated',
      stageDeadline: 'enabled',
      wordSupply: 'both',
    }),
  },
  {
    name: 'rewards without statistics',
    features: featureProfile({ stats: 'none' }),
  },
  {
    name: 'no bots, statistics or rewards',
    features: featureProfile({ bots: 'none', stats: 'none', rewards: 'none' }),
  },
  {
    name: 'identities and deadlines without bots, statistics or rewards',
    features: featureProfile({
      identity: 'private',
      stageDeadline: 'enabled',
      bots: 'none',
      stats: 'none',
      rewards: 'none',
    }),
  },
];

export function renderAudioFixture(features) {
  // Render the complete template tree from feature profiles so both
  // derived audio states use the generator's whole-file gates and
  // destination rendering.
  const names = deriveGameNames('demoproto');
  const extraTokens = {
    ...SCAFFOLD_ID_TOKENS,
    __GAME_DISPLAY_NAME__: '演示原型',
    __GAME_ICON_NAME__: 'game-controller-outline',
    __GAME_ICON_COMPONENT__: 'IconGameControllerOutline',
    __GAME_TIER__: 'mini',
    __GAME_FEATURE_ARGS__: FEATURE_KEYS.map(
      (key) => ` --feature ${key}=${DEFAULT_FEATURE_PROFILE[key]}`,
    ).join(''),
    __GAME_FEATURES__: FEATURE_KEYS.map((key) => `${key}=${DEFAULT_FEATURE_PROFILE[key]}`).join(
      '、',
    ),
    __GAME_CAPABILITIES__: '无（基础接线）',
    __GAME_FEATURE_IDENTITY__: '无',
    __GAME_FEATURE_NIGHT__: '无',
    __GAME_FEATURE_GUIDED_NARRATION__: '无',
    __GAME_FEATURE_STAGE_DEADLINE__: '无',
    __GAME_FEATURE_WORD_SUPPLY__: '无',
    __GAME_FEATURE_BOTS__: 'enabled',
    __GAME_FEATURE_STATS__: 'enabled',
    __GAME_FEATURE_REWARDS__: 'flat',
    __GAME_COMPLETION_TYPE__: 'DemoprotoCompletionPayload | ',
    __GAME_REQUIREMENT_COUNT__: '11',
    __GAME_TEST_BEGIN__:
      "session.send({ type: 'demoproto.game.begin', gameSequence: session.state.gameSequence });",
  };
  const withDerivedCapabilities = (features) => ({
    ...deriveCapabilities(features),
    sharedSteps: features.night === 'narrated',
    armDeadlineAtBegin: false,
    stageDeadlineAtStart: false,
    completion: features.rewards !== 'none',
    businessStats: features.stats === 'enabled',
  });
  const renderTree = (capabilities) => {
    const rendered = new Map();
    for (const layer of ['shared', 'game']) {
      const layerDir = path.join(REPO_ROOT, 'scripts/lib/new-game/templates', layer);
      const walk = (current) => {
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const entryPath = path.join(current, entry.name);
          if (entry.isDirectory()) {
            walk(entryPath);
          } else if (entry.name.endsWith('.tmpl')) {
            const relative = path.relative(layerDir, entryPath).slice(0, -'.tmpl'.length);
            const gate = FILE_CAPABILITY_GATES[relative];
            if (gate !== undefined && capabilities[gate] !== true) continue;
            const destination = renderTemplateFile(relative.split(path.sep).join('/'), {
              names,
              capabilities,
              extraTokens,
            });
            rendered.set(
              destination,
              renderTemplateFile(fs.readFileSync(entryPath, 'utf8'), {
                names,
                capabilities,
                extraTokens,
              }),
            );
          }
        }
      };
      walk(layerDir);
    }
    return rendered;
  };

  return renderTree(withDerivedCapabilities(features));
}
