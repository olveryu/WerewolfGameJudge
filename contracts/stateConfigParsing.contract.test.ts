/**
 * Contract test: game state codecs decode `config` only through the shared `parseConfig`.
 *
 * The config schema (`<GAME>_CONFIG_SCHEMA`) is the single declaration of a game's config keys
 * and value ranges; `parseConfig` (packages/game-engine/src/platform/config/parseConfig.ts)
 * derives state decoding from it. A state codec that restates config keys — a `parse*Config`
 * function or an inline decoder — is a second implementation and drifts from the schema.
 *
 * Not covered:
 * - werewolf: its state holds `GameRuleOverrides`, a partial object of optional keys, not the
 *   exact-key config `parseConfig` decodes.
 * - toolbox: its config is not a `GameConfigSchema`.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import * as ts from 'typescript';

const REPO_ROOT = join(import.meta.dirname, '..');
const GAMES_DIR = 'packages/game-engine/src/games';
const NOT_COVERED = new Set(['werewolf', 'toolbox']);
const CONFIG_PARSER_NAME = /^parse\w*Config$/;

function stateSourceFiles(): string[] {
  return readdirSync(join(REPO_ROOT, GAMES_DIR), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !NOT_COVERED.has(entry.name))
    .flatMap((entry) => {
      const stateDir = `${GAMES_DIR}/${entry.name}/state`;
      return readdirSync(join(REPO_ROOT, stateDir))
        .filter((file) => file.endsWith('.ts'))
        .map((file) => `${stateDir}/${file}`);
    });
}

function isSchemaParseCall(node: ts.Expression): boolean {
  if (!ts.isCallExpression(node)) return false;
  const [schema] = node.arguments;
  return (
    ts.isIdentifier(node.expression) &&
    node.expression.text === 'parseConfig' &&
    node.arguments.length === 3 &&
    schema !== undefined &&
    ts.isIdentifier(schema) &&
    schema.text.endsWith('_CONFIG_SCHEMA')
  );
}

/** A viewer projection copies the decoded state's config; it does not decode wire input. */
function isProjectedConfig(property: ts.PropertyAssignment): boolean {
  const access = property.initializer;
  const statement = property.parent.parent;
  if (
    !ts.isPropertyAccessExpression(access) ||
    access.questionDotToken ||
    access.name.text !== 'config' ||
    !ts.isIdentifier(access.expression) ||
    !ts.isReturnStatement(statement) ||
    !ts.isBlock(statement.parent)
  ) {
    return false;
  }
  const project = statement.parent.parent;
  if (!ts.isFunctionDeclaration(project) || !project.name) return false;
  const game = /^project(\w+)StateForUser$/.exec(project.name.text)?.[1];
  const [state] = project.parameters;
  return (
    game !== undefined &&
    project.type?.getText() === `${game}View` &&
    state !== undefined &&
    state.type?.getText() === `${game}State` &&
    ts.isIdentifier(state.name) &&
    state.name.text === access.expression.text
  );
}

/** Violations in one source text, each as `file:line message`. */
function configParsingViolations(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];
  const report = (node: ts.Node, message: string) => {
    const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
    violations.push(`${file}:${line + 1} ${message}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name && CONFIG_PARSER_NAME.test(node.name.text)) {
      report(node, `declares config parser ${node.name.text}`);
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      CONFIG_PARSER_NAME.test(node.name.text)
    ) {
      report(node, `declares config parser ${node.name.text}`);
    }
    if (
      ts.isPropertyAssignment(node) &&
      ts.isObjectLiteralExpression(node.parent) &&
      node.name.getText(source) === 'config' &&
      !isSchemaParseCall(node.initializer) &&
      !isProjectedConfig(node)
    ) {
      report(node, 'decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)');
    }
    if (ts.isShorthandPropertyAssignment(node) && node.name.text === 'config') {
      report(node, 'decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)');
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return violations;
}

describe('state config parsing contract', () => {
  it('decodes every state config through parseConfig and declares no per-game config parser', () => {
    const files = stateSourceFiles();
    expect(files.length).toBeGreaterThan(0);
    const violations = files.flatMap((file) =>
      configParsingViolations(file, readFileSync(join(REPO_ROOT, file), 'utf8')),
    );
    expect(violations).toEqual([]);
  });

  it('catches a hand-written config parser and an inline config decoder', () => {
    const file = `${GAMES_DIR}/sample/state/parseState.ts`;
    const handWritten = [
      'export function parseSampleConfig(value: unknown, path: string) {',
      '  const raw = parseObject(value, path);',
      '  return finishObject(raw, { hasBlank: parseBoolean(raw.hasBlank, path) }, path);',
      '}',
      'const parseOtherConfig = (value: unknown) => value;',
      'const state = { config: parseSampleConfig(raw.config, `${path}.config`) };',
      'const inline = { config: finishObject(raw.config, {}, path) };',
      'const shorthand = { config };',
      'const wrongSchema = { config: parseConfig(schema, raw.config, path) };',
    ].join('\n');

    expect(configParsingViolations(file, handWritten)).toEqual([
      `${file}:1 declares config parser parseSampleConfig`,
      `${file}:5 declares config parser parseOtherConfig`,
      `${file}:6 decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)`,
      `${file}:7 decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)`,
      `${file}:8 decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)`,
      `${file}:9 decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)`,
    ]);
    expect(
      configParsingViolations(
        file,
        'const state = { config: parseConfig(SAMPLE_CONFIG_SCHEMA, raw.config, `${path}.config`) };',
      ),
    ).toEqual([]);
  });

  it('allows only direct config forwarding from the typed state parameter of a projection', () => {
    const file = `${GAMES_DIR}/sample/state/view.ts`;
    const source = [
      'function projectSampleStateForUser(decoded: SampleState, userId: string): SampleView {',
      '  return { config: decoded.config };',
      '}',
      'function projectOtherStateForUser(state: unknown): OtherView { return { config: state.config }; }',
      'function parseState(state: SampleState) { return { config: state.config }; }',
      'function projectNextStateForUser(state: NextState): NextView {',
      '  return { config: raw.config };',
      '}',
      'function projectLastStateForUser(state: LastState): LastView {',
      '  return { config: decode(state.config) };',
      '}',
      'const parseViewConfig = (value: unknown) => value;',
    ].join('\n');
    expect(configParsingViolations(file, source)).toEqual([
      ...[4, 5, 7, 10].map(
        (line) => `${file}:${line} decodes config without parseConfig(<GAME>_CONFIG_SCHEMA, …)`,
      ),
      `${file}:12 declares config parser parseViewConfig`,
    ]);
  });
});
