/**
 * Contract: every game draws only its own identity art, and the new-game templates borrow none.
 *
 * - Line art and the dealt card's 1024px portraits: a game (`packages/web/src/games/<game>/`) names
 *   only its own folder — a `reveal/lineart/<game>/` or `reveal/portrait/<game>/` path, or
 *   `getRevealLineart('<game>', …)` / `getRevealPortrait('<game>', …)` with the game id as a
 *   string literal (read from the syntax tree, so a call prettier wraps over lines is the same
 *   call). A template names only `__GAME_ID__`.
 * - Role portraits (`assets/avatars/web/`, one flat folder shared by every game): each file a game
 *   imports is imported by that game alone, and a template imports only `__GAME_ID__-…` files.
 *
 * A generated skeleton that borrowed another game's file (Undercover's `word.svg` line art and
 * `blank.webp` portrait, before) compiled and ran while showing someone else's art; this contract
 * turns that into a red test naming the file and line. Lives in the root project because it reads
 * the web package and the generator templates together.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import { glob } from 'glob';
import * as ts from 'typescript';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const GAMES_DIR = 'packages/web/src/games';
const TEMPLATES_DIR = 'scripts/lib/new-game/templates';
const TEMPLATE_GAME_ID = '__GAME_ID__';

const REVEAL_FOLDER_PATH = /reveal\/(?:lineart|portrait)\/([^/'"`]+)\//g;
/** The shared lookups that take the owning game's id first. */
const OWNED_LOOKUPS: ReadonlySet<string> = new Set(['getRevealLineart', 'getRevealPortrait']);
const PORTRAIT_PATH = /assets\/avatars\/web\/([^/'"`]+\.webp)/g;

interface Reference {
  readonly file: string;
  readonly line: number;
  readonly value: string;
}

function references(file: string, pattern: RegExp): Reference[] {
  const lines = fs.readFileSync(path.join(REPO_ROOT, file), 'utf8').split('\n');
  return lines.flatMap((text, index) =>
    [...text.matchAll(pattern)].map(([, value]) => {
      if (value === undefined) throw new Error(`[FAIL-FAST] ${pattern} captured nothing`);
      return { file, line: index + 1, value: value.trim() };
    }),
  );
}

interface LookupCall extends Reference {
  readonly lookup: string;
}

/**
 * Every owned-lookup call (`getRevealLineart(…)`, `getRevealPortrait(…)`) in a TypeScript source,
 * with its first argument: a string literal quoted (`'werewolf'`), anything else as its source
 * text, which never starts with a quote.
 */
function lookupCalls(file: string, text: string): LookupCall[] {
  const source = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /\.tsx(\.tmpl)*$/.test(file) ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const calls: LookupCall[] = [];
  const visit = (node: ts.Node): void => {
    const lookup = ts.isCallExpression(node)
      ? ts.isIdentifier(node.expression)
        ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name.text
          : null
      : null;
    if (ts.isCallExpression(node) && lookup !== null && OWNED_LOOKUPS.has(lookup)) {
      const [first] = node.arguments;
      calls.push({
        lookup,
        file,
        line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        value:
          first === undefined
            ? '<no argument>'
            : ts.isStringLiteralLike(first)
              ? `'${first.text}'`
              : first.getText(source),
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return calls;
}

/** The call violations of one source: every call whose game is not the literal owner id. */
function lookupCallViolations(file: string, text: string, owner: string): string[] {
  return lookupCalls(file, text)
    .filter((ref) => ref.value !== `'${owner}'`)
    .map((ref) => `${at(ref)} calls ${ref.lookup}(${ref.value}, …); pass the literal '${owner}'`);
}

const TYPESCRIPT_SOURCE = /\.tsx?(\.tmpl)*$/;

function at({ file, line }: Reference): string {
  return `${file}:${line}`;
}

/** Each scanned source with the game id it belongs to. */
function ownedSources(): readonly { readonly file: string; readonly owner: string }[] {
  const games = glob.sync(`${GAMES_DIR}/*/**/*.{ts,tsx,css}`, { cwd: REPO_ROOT }).map((file) => {
    const owner = file.slice(GAMES_DIR.length + 1).split('/', 1)[0];
    if (owner === undefined) throw new Error(`[FAIL-FAST] No game folder in ${file}`);
    return { file, owner };
  });
  const templates = glob
    .sync(`${TEMPLATES_DIR}/**/*.tmpl`, { cwd: REPO_ROOT })
    .map((file) => ({ file, owner: TEMPLATE_GAME_ID }));
  return [...games, ...templates].toSorted((a, b) => a.file.localeCompare(b.file));
}

describe('identity art ownership', () => {
  it('scans every game and the templates', () => {
    const owners = new Set(ownedSources().map(({ owner }) => owner));
    expect(owners).toContain(TEMPLATE_GAME_ID);
    expect(owners).toContain('werewolf');
    expect(owners).toContain('undercover');
  });

  it('names only the owning game’s line art and card portrait folders', () => {
    const violations = ownedSources().flatMap(({ file, owner }) => [
      ...references(file, REVEAL_FOLDER_PATH)
        .filter((ref) => ref.value !== owner)
        .map((ref) => `${at(ref)} reads reveal art folder "${ref.value}", owner is "${owner}"`),
      ...(TYPESCRIPT_SOURCE.test(file)
        ? lookupCallViolations(file, fs.readFileSync(path.join(REPO_ROOT, file), 'utf8'), owner)
        : []),
    ]);
    expect(violations).toEqual([]);
  });

  it('reads an owned-lookup call however it is wrapped', () => {
    const wrapped = [
      'const own = getRevealLineart(',
      "  'werewolf',",
      '  WEREWOLF_SEER,',
      ');',
      'const borrowed = revealAssets.getRevealLineart(',
      "  'undercover',",
      '  id,',
      ');',
      'const computed = getRevealLineart(gameId, id);',
      'const shadowed = getRevealLineart(werewolf, id);',
      "const ownPortrait = getRevealPortrait('werewolf', id);",
      'const borrowedPortrait = revealAssets.getRevealPortrait(',
      "  'avalon',",
      '  id,',
      ');',
    ].join('\n');
    expect(lookupCallViolations('probe.ts', wrapped, 'werewolf')).toEqual([
      "probe.ts:5 calls getRevealLineart('undercover', …); pass the literal 'werewolf'",
      "probe.ts:9 calls getRevealLineart(gameId, …); pass the literal 'werewolf'",
      "probe.ts:10 calls getRevealLineart(werewolf, …); pass the literal 'werewolf'",
      "probe.ts:12 calls getRevealPortrait('avalon', …); pass the literal 'werewolf'",
    ]);
  });

  it('imports each role portrait from one game only, and none from a template but its own', () => {
    const importers = new Map<string, Reference[]>();
    const violations: string[] = [];
    for (const { file, owner } of ownedSources()) {
      for (const ref of references(file, PORTRAIT_PATH)) {
        if (owner === TEMPLATE_GAME_ID) {
          if (!ref.value.startsWith(`${TEMPLATE_GAME_ID}-`)) {
            violations.push(
              `${at(ref)} imports portrait ${ref.value}; a template imports only ${TEMPLATE_GAME_ID}-… files`,
            );
          }
          continue;
        }
        const games = importers.get(ref.value) ?? [];
        games.push({ ...ref, value: owner });
        importers.set(ref.value, games);
      }
    }
    for (const [portrait, refs] of importers) {
      const games = new Set(refs.map(({ value }) => value));
      if (games.size > 1) {
        violations.push(
          `portrait ${portrait} is imported by ${[...games].join(', ')}: ${refs.map(at).join(', ')}`,
        );
      }
    }
    expect(violations).toEqual([]);
  });
});
