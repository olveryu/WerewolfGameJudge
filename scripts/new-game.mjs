#!/usr/bin/env node
/**
 * `pnpm new-game <gameId> [--feature <key=value> ...]` — scaffold a new game.
 *
 * Produces the full skeleton (engine, Worker module, client module,
 * design doc, registration migration) from the templates under
 * scripts/lib/new-game/templates and wires the game into the registry,
 * the reward parameter table, the three catalogs, and the contract
 * expectation lists. Prints an integration report at the repo root
 * listing what was written and the manual steps that remain.
 */

import path from 'node:path';
import { parseArgs as parseCli } from 'node:util';

import {
  DEFAULT_REWARDS,
  FEATURE_KEYS,
  parseFeatureDeclarations,
} from './lib/new-game/features.mjs';

const USAGE = `Usage: pnpm new-game <gameId> [options]

Options:
  --feature <key=value>      Declare a game feature (repeatable; every feature is required).
                             Keys: ${FEATURE_KEYS.join(', ')}.
                             Use the values listed in new-game references/generator.md.
  --production               Register in the production registry and Home contract
                             (default: registered but
                             hidden from player surfaces until the go-live step).
  --name <text>              Home display name (default: the game id).
  --icon <ionicon-name>      Home icon (default: game-controller-outline).
  --tier <main|mini>         Home tier (default: mini).
  --xp <n>                   Completion reward XP (default: ${DEFAULT_REWARDS.xpEarned}; rewards=flat only).
  --daily-target <n>         Daily completion target (default: ${DEFAULT_REWARDS.dailyCompletionTarget}; rewards=flat only).
  --word-category <id=name>  Approved word category, repeatable, in display order
                             (required exactly when wordSupply is not none).
`;

/** Reward values must be plain non-negative integers — no partial parses. */
function parseRewardValue(option, raw) {
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new Error(`${option} expects a non-negative integer, got "${raw}".`);
  return Number.parseInt(raw, 10);
}

export function parseArgs(argv) {
  const options = { rewardOverrides: {} };
  const {
    values,
    positionals: positional,
    tokens,
  } = parseCli({
    args: argv,
    allowPositionals: true,
    tokens: true,
    options: {
      feature: { type: 'string', multiple: true },
      'word-category': { type: 'string', multiple: true },
      name: { type: 'string' },
      icon: { type: 'string' },
      tier: { type: 'string' },
      xp: { type: 'string' },
      'daily-target': { type: 'string' },
      production: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== 'option') continue;
    if (token.value?.trim() === '') throw new Error(`Empty --${token.name}`);
    if (['feature', 'word-category'].includes(token.name)) continue;
    if (seen.has(token.name)) throw new Error(`Duplicate --${token.name}`);
    seen.add(token.name);
  }
  options.featureDeclarations = values.feature ?? [];
  if (values.name !== undefined) options.displayName = values.name;
  if (values.icon !== undefined) options.iconName = values.icon;
  if (values.tier !== undefined) options.tier = values.tier;
  if (values.production) options.production = true;
  if (values.help) options.help = true;
  if (values.xp !== undefined)
    options.rewardOverrides.xpEarned = parseRewardValue('--xp', values.xp);
  if (values['daily-target'] !== undefined)
    options.rewardOverrides.dailyCompletionTarget = parseRewardValue(
      '--daily-target',
      values['daily-target'],
    );
  for (const raw of values['word-category'] ?? []) {
    const separator = raw.indexOf('=');
    if (separator <= 0) throw new Error(`--word-category expects <id>=<name>, got "${raw}".`);
    options.wordCategories ??= [];
    options.wordCategories.push({
      id: raw.slice(0, separator),
      name: raw.slice(separator + 1),
    });
  }
  if (positional.length > 1)
    throw new Error(`Expected exactly one game id, got: ${positional.join(', ')}`);
  options.gameId = positional[0];
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help === true || options.gameId === undefined) {
    process.stdout.write(USAGE);
    if (options.gameId === undefined && options.help !== true) process.exitCode = 1;
    return;
  }
  options.features = parseFeatureDeclarations(options.featureDeclarations);
  delete options.featureDeclarations;
  if (options.tier !== undefined && options.tier !== 'main' && options.tier !== 'mini') {
    throw new Error(`Invalid --tier "${options.tier}": expected "main" or "mini".`);
  }
  const hasRewardOverrides = Object.keys(options.rewardOverrides).length > 0;
  if (options.features.rewards === 'none' && hasRewardOverrides) {
    throw new Error('--xp and --daily-target need --feature rewards=flat.');
  }
  if (options.features.rewards === 'flat') {
    options.rewards = { ...DEFAULT_REWARDS, ...options.rewardOverrides };
  }
  delete options.rewardOverrides;
  // Invalid CLI input should not load the TypeScript generator.
  const { generateNewGame } = await import('./lib/new-game/generate.mjs');
  const summary = generateNewGame({ rootDir: process.cwd(), ...options });
  process.stdout.write(
    [
      `Created ${summary.createdFiles.length} files and updated ${summary.editedFiles.length} shared files for "${options.gameId}" (features: ${FEATURE_KEYS.map((key) => `${key}=${options.features[key]}`).join(', ')}).`,
      `Registration migration: packages/api-worker/migrations/${summary.migrationName}`,
      options.production
        ? 'Directory visibility: visible in Home/create lists (--production; registry and Home contract synchronized).'
        : 'Directory visibility: hidden from Home/create lists (registered only; see report step 9).',
      options.features.identity === 'private'
        ? 'Room layout: persistent seat board with public role configuration and private identity actions.'
        : 'Room layout: lobby seat board, then the non-identity workspace.',
      summary.formatted
        ? 'Generated files were formatted with the repository prettier.'
        : 'Warning: prettier was not found; run pnpm format:write before committing.',
      `Integration report: ${path.join(process.cwd(), summary.reportPath)}`,
      'Next: read the report, fill every TODO(gameplay), and run the quality gates before opening a PR.',
      '',
    ].join('\n'),
  );
}

try {
  await main();
} catch (error) {
  // Print the whole cause chain: preflight and replay errors wrap the
  // original SQLite/IO error as `cause`.
  const lines = [];
  for (let current = error; current !== undefined; current = current.cause) {
    lines.push(current instanceof Error ? current.message : String(current));
    if (!(current instanceof Error)) break;
  }
  process.stderr.write(`new-game: ${lines.join('\n  caused by: ')}\n`);
  process.exitCode = 1;
}
