/**
 * Finds every size threshold the player app writes, for `theme/windowClass.test.ts`.
 *
 * Stylesheets: each width, height, inline-size, block-size, aspect-ratio or orientation feature in
 * an `@media` or `@container` prelude, in prefix (`min-width: 600px`) or range (`width < 30rem`,
 * `600px <= width`) syntax. A prelude naming a size feature in a shape the parser does not read
 * throws instead of passing.
 *
 * Script, read with the TypeScript AST (names do not matter, bindings do):
 *   - A viewport measure is `window.innerWidth`/`innerHeight`/`outerWidth`/`outerHeight`,
 *     `window.visualViewport` and `window.screen` (and their bare globals), and
 *     `document.documentElement`/`document.body` `clientWidth`/`clientHeight`.
 *   - It flows through variables and assignments, destructuring, arithmetic, `??`/`||`,
 *     conditionals, `Math.*`, `useState` (its initial value and its setter), `useMemo` and
 *     `useSyncExternalStore` getters, function arguments and return values, and JSX props (a
 *     destructured prop or `props.name`), across files through imports (`@/` and relative).
 *   - A comparison (`<`, `<=`, `>`, `>=`, `==`, `!=`, `===`, `!==`) between a measure and a constant
 *     is a threshold. A constant is a number literal or a `const` built from them (arithmetic,
 *     `Math.*`, a property of a `const` object literal), followed through aliases and imports; the
 *     threshold carries every named binding on that chain. A bare `0` is a sign check, not a
 *     threshold.
 *   - A `matchMedia` query is read as a stylesheet prelude; a substitution that is not a constant
 *     throws.
 * Not followed: object and array literals (a measure stored in one is lost), React context,
 * external stores, refs and class fields. A measure read through those
 * is out of reach, so the window class rule in docs/DESIGN.md still binds code review.
 */
import { dirname, join, normalize } from 'node:path';

import ts from 'typescript';

const SIZE_FEATURES = '(?:width|height|inline-size|block-size|aspect-ratio|orientation)';
const FEATURE_WORD = new RegExp(`(?<![\\w-])(?:min-|max-)?${SIZE_FEATURES}(?![\\w-])`);
const PREFIX_FORM = new RegExp(`^(?:min-|max-)?(${SIZE_FEATURES})\\s*:\\s*(.+)$`, 's');
const RANGE_PART = new RegExp(`^${SIZE_FEATURES}$`);
const COMPARATOR = /\s*(?:<=|>=|<|>|=)\s*/;

export interface SizeCondition {
  /** `@media` or `@container`. */
  readonly rule: '@media' | '@container';
  /** `axis:value`, whitespace removed: `height:480px`, `width:calc(2*83px+14px)`. */
  readonly feature: string;
  readonly line: number;
}

/** Every parenthesised group's inner text, innermost groups included. */
function groups(prelude: string): string[] {
  const found: string[] = [];
  const open: number[] = [];
  for (let index = 0; index < prelude.length; index += 1) {
    if (prelude[index] === '(') open.push(index);
    if (prelude[index] === ')') {
      const start = open.pop();
      if (start === undefined) throw new Error(`[viewport scan] unbalanced ")" in "${prelude}"`);
      found.push(prelude.slice(start + 1, index));
    }
  }
  return found;
}

/** The size features of one `@media`/`@container` prelude (or a `matchMedia` query). */
export function preludeFeatures(prelude: string): string[] {
  const features: string[] = [];
  for (const group of groups(prelude)) {
    const text = group.trim();
    const prefix = PREFIX_FORM.exec(text);
    if (prefix !== null) {
      const [, axis, value] = prefix;
      if (axis === undefined || value === undefined) {
        throw new Error('[viewport scan] prefix capture groups are required');
      }
      features.push(`${axis}:${value.replace(/\s+/g, '')}`);
      continue;
    }
    // A range group splits on comparators that sit outside nested calc() parentheses.
    if (!COMPARATOR.test(text) || !FEATURE_WORD.test(text)) continue;
    const parts = splitTopLevel(text);
    const axis = parts.find((part) => RANGE_PART.test(part));
    if (axis === undefined) continue;
    for (const part of parts) {
      if (part !== axis) features.push(`${axis}:${part.replace(/\s+/g, '')}`);
    }
  }
  if (features.length === 0 && FEATURE_WORD.test(prelude.replace(/style\([^)]*\)/g, ''))) {
    throw new Error(`[viewport scan] size feature in an unread shape: "${prelude.trim()}"`);
  }
  return features;
}

function splitTopLevel(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth === 0 && (char === '<' || char === '>' || char === '=')) {
      parts.push(text.slice(start, index).trim());
      while (text[index + 1] === '=') index += 1;
      start = index + 1;
    }
  }
  parts.push(text.slice(start).trim());
  return parts.filter((part) => part !== '');
}

/** Every size condition in a stylesheet's `@media` and `@container` preludes. */
export function stylesheetConditions(css: string): SizeCondition[] {
  const found: SizeCondition[] = [];
  for (const match of css.matchAll(/@(media|container)\b([^{;]*)\{/g)) {
    const [, rule, prelude] = match;
    if (rule === undefined || prelude === undefined) {
      throw new Error('[viewport scan] at-rule capture groups are required');
    }
    const line = css.slice(0, match.index).split('\n').length;
    for (const feature of preludeFeatures(prelude)) {
      found.push({ rule: rule === 'media' ? '@media' : '@container', feature, line });
    }
  }
  return found;
}

/** A named binding on a constant's chain: the file (relative to the scanned root) and its name. */
export interface ConstantName {
  readonly file: string;
  readonly name: string;
}

export interface ScriptThreshold {
  readonly file: string;
  readonly line: number;
  /** The comparison as written. */
  readonly text: string;
  readonly value: number;
  /** Named bindings from the comparison to the literal; empty for a bare literal. */
  readonly names: readonly ConstantName[];
}

export interface ScriptMediaQuery {
  readonly file: string;
  readonly line: number;
  /** The query with constant substitutions written in. */
  readonly query: string;
}

type FunctionNode =
  ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression | ts.MethodDeclaration;
type Binding =
  ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement | ts.FunctionDeclaration;

const VIEWPORT_GLOBALS: ReadonlySet<string> = new Set([
  'innerWidth',
  'innerHeight',
  'outerWidth',
  'outerHeight',
  'visualViewport',
  'screen',
]);
const ARITHMETIC: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
]);
const COMPARISON: ReadonlySet<ts.SyntaxKind> = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
]);
/** React hooks whose argument (value or getter) becomes the hook's value: name → argument index. */
const VALUE_HOOKS: ReadonlyMap<string, number> = new Map([
  ['useState', 0],
  ['useMemo', 0],
  ['useSyncExternalStore', 1],
]);

const isFunctionNode = (node: ts.Node): node is FunctionNode =>
  ts.isFunctionDeclaration(node) ||
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isMethodDeclaration(node);

function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isNonNullExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isTypeAssertionExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/**
 * The script sources under one root, keyed by path relative to it (`components/sheetSize.ts`),
 * with viewport measures traced to their comparisons.
 */
export class ViewportScript {
  private readonly sources = new Map<string, ts.SourceFile>();
  private readonly paths = new Map<ts.SourceFile, string>();
  private readonly tainted = new Set<ts.Node>();
  /** A component's `props` parameter → the props passed a measure. */
  private readonly taintedProps = new Map<ts.Node, Set<string>>();

  constructor(files: ReadonlyMap<string, string>) {
    for (const [path, text] of files) {
      const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
      this.sources.set(path, source);
      this.paths.set(source, path);
    }
    this.propagate();
  }

  /** Every comparison between a viewport measure and a constant. */
  thresholds(): ScriptThreshold[] {
    const found: ScriptThreshold[] = [];
    this.each((node) => {
      if (!ts.isBinaryExpression(node) || !COMPARISON.has(node.operatorToken.kind)) return;
      const left = this.isMeasure(node.left);
      const right = this.isMeasure(node.right);
      if (left === right) return;
      const constant = this.constant(left ? node.right : node.left);
      // A bare 0 is a sign check (whether a measured inset exists), not a threshold.
      if (constant === undefined || (constant.value === 0 && constant.names.length === 0)) return;
      found.push({ ...this.where(node), text: node.getText(), ...constant });
    });
    return found;
  }

  /** Every `matchMedia` query. */
  mediaQueries(): ScriptMediaQuery[] {
    const found: ScriptMediaQuery[] = [];
    this.each((node) => {
      if (!ts.isCallExpression(node) || !this.isMatchMedia(node.expression)) return;
      const [argument] = node.arguments;
      if (argument === undefined) throw new Error('[viewport scan] matchMedia needs a query');
      found.push({ ...this.where(node), query: this.text(argument, node) });
    });
    return found;
  }

  private each(visit: (node: ts.Node) => void): void {
    for (const source of this.sources.values()) {
      const walk = (node: ts.Node): void => {
        visit(node);
        ts.forEachChild(node, walk);
      };
      walk(source);
    }
  }

  private where(node: ts.Node): { file: string; line: number } {
    const source = node.getSourceFile();
    const file = this.paths.get(source);
    if (file === undefined) throw new Error('[viewport scan] node outside the scanned sources');
    return { file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 };
  }

  private mark(node: ts.Node): boolean {
    if (this.tainted.has(node)) return false;
    this.tainted.add(node);
    return true;
  }

  /** Marks a binding name (and every element of a pattern: a measured object's properties). */
  private markName(declaration: ts.Node, name: ts.BindingName): boolean {
    if (ts.isIdentifier(name)) return this.mark(declaration);
    let changed = false;
    for (const element of name.elements) {
      if (ts.isBindingElement(element)) changed = this.markName(element, element.name) || changed;
    }
    return changed;
  }

  private propagate(): void {
    let changed = true;
    while (changed) {
      changed = false;
      this.each((node) => {
        if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
          if (this.isMeasure(node.initializer)) changed = this.markName(node, node.name) || changed;
        } else if (
          ts.isBinaryExpression(node) &&
          node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
          ts.isIdentifier(node.left) &&
          this.isMeasure(node.right)
        ) {
          const binding = this.lookup(node.left);
          if (binding !== undefined) changed = this.mark(binding) || changed;
        } else if (ts.isCallExpression(node)) {
          changed = this.flowIntoCall(node) || changed;
        } else if (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) {
          changed = this.flowIntoProps(node) || changed;
        } else if (isFunctionNode(node) && !this.tainted.has(node) && this.returnsMeasure(node)) {
          changed = this.mark(node) || changed;
        }
      });
    }
  }

  private flowIntoCall(call: ts.CallExpression): boolean {
    let changed = false;
    const target = this.functionOf(call.expression);
    if (target !== undefined) {
      call.arguments.forEach((argument, index) => {
        const parameter = target.parameters[index];
        if (parameter !== undefined && this.isMeasure(argument)) {
          changed = this.markName(parameter, parameter.name) || changed;
        }
      });
    }
    // A `useState` setter called with a measure makes the state a measure.
    if (ts.isIdentifier(call.expression)) {
      const setter = this.lookup(call.expression);
      const [value] = call.arguments;
      if (
        setter !== undefined &&
        ts.isBindingElement(setter) &&
        ts.isArrayBindingPattern(setter.parent) &&
        setter.parent.elements.indexOf(setter) === 1 &&
        value !== undefined &&
        this.isMeasure(value)
      ) {
        const state = setter.parent.elements[0];
        if (state !== undefined && ts.isBindingElement(state)) {
          changed = this.markName(state, state.name) || changed;
        }
      }
    }
    return changed;
  }

  private flowIntoProps(element: ts.JsxSelfClosingElement | ts.JsxOpeningElement): boolean {
    const target = this.functionOf(element.tagName);
    const props = target?.parameters[0];
    if (props === undefined) return false;
    let changed = false;
    for (const attribute of element.attributes.properties) {
      if (!ts.isJsxAttribute(attribute) || attribute.initializer === undefined) continue;
      if (!ts.isJsxExpression(attribute.initializer)) continue;
      const value = attribute.initializer.expression;
      if (value === undefined || !this.isMeasure(value)) continue;
      const name = attribute.name.getText();
      if (ts.isIdentifier(props.name)) {
        const fields = this.taintedProps.get(props) ?? new Set<string>();
        if (fields.has(name)) continue;
        this.taintedProps.set(props, fields.add(name));
        changed = true;
        continue;
      }
      if (!ts.isObjectBindingPattern(props.name)) continue;
      for (const prop of props.name.elements) {
        if ((prop.propertyName ?? prop.name).getText() === name) {
          changed = this.markName(prop, prop.name) || changed;
        }
      }
    }
    return changed;
  }

  private returnsMeasure(fn: FunctionNode): boolean {
    if (fn.body === undefined) return false;
    if (!ts.isBlock(fn.body)) return this.isMeasure(fn.body);
    let found = false;
    const walk = (node: ts.Node): void => {
      if (found || (node !== fn.body && isFunctionNode(node))) return;
      if (ts.isReturnStatement(node) && node.expression !== undefined) {
        found = this.isMeasure(node.expression);
      }
      ts.forEachChild(node, walk);
    };
    walk(fn.body);
    return found;
  }

  /** Whether an expression carries a viewport measure. */
  private isMeasure(raw: ts.Expression): boolean {
    const expression = unwrap(raw);
    if (ts.isIdentifier(expression)) {
      const binding = this.lookup(expression);
      return binding === undefined
        ? VIEWPORT_GLOBALS.has(expression.text)
        : this.tainted.has(binding);
    }
    if (ts.isPropertyAccessExpression(expression)) {
      return (
        this.isMeasure(expression.expression) ||
        this.isMeasureSource(expression) ||
        this.isMeasuredProp(expression)
      );
    }
    if (ts.isCallExpression(expression)) return this.callIsMeasure(expression);
    if (ts.isBinaryExpression(expression)) {
      return (
        ARITHMETIC.has(expression.operatorToken.kind) &&
        (this.isMeasure(expression.left) || this.isMeasure(expression.right))
      );
    }
    if (ts.isConditionalExpression(expression)) {
      return this.isMeasure(expression.whenTrue) || this.isMeasure(expression.whenFalse);
    }
    if (ts.isPrefixUnaryExpression(expression)) return this.isMeasure(expression.operand);
    return false;
  }

  /** `props.width` where a JSX call site passed `width` a measure. */
  private isMeasuredProp(access: ts.PropertyAccessExpression): boolean {
    const owner = unwrap(access.expression);
    if (!ts.isIdentifier(owner)) return false;
    const binding = this.lookup(owner);
    return (
      binding !== undefined && (this.taintedProps.get(binding)?.has(access.name.text) ?? false)
    );
  }

  /** `window.innerWidth`, `window.visualViewport`, `document.documentElement.clientWidth`… */
  private isMeasureSource(access: ts.PropertyAccessExpression): boolean {
    const name = access.name.text;
    const owner = unwrap(access.expression);
    if (ts.isIdentifier(owner) && this.lookup(owner) === undefined) {
      if ((owner.text === 'window' || owner.text === 'globalThis') && VIEWPORT_GLOBALS.has(name)) {
        return true;
      }
    }
    if (name !== 'clientWidth' && name !== 'clientHeight') return false;
    return ['document.documentElement', 'document.body'].includes(owner.getText());
  }

  private callIsMeasure(call: ts.CallExpression): boolean {
    const callee = unwrap(call.expression);
    if (
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      callee.expression.text === 'Math'
    ) {
      return call.arguments.some((argument) => this.isMeasure(argument));
    }
    const hook = ts.isIdentifier(callee) ? VALUE_HOOKS.get(callee.text) : undefined;
    if (hook !== undefined) {
      const argument = call.arguments[hook];
      if (argument === undefined) return false;
      const value = unwrap(argument);
      return isFunctionNode(value) ? this.returnsMeasure(value) : this.isMeasure(value);
    }
    const target = this.functionOf(callee);
    return target !== undefined && this.tainted.has(target);
  }

  /** The function a callee or JSX tag names, when it is declared in the scanned sources. */
  private functionOf(raw: ts.Node): FunctionNode | undefined {
    const callee = ts.isExpression(raw) ? unwrap(raw) : raw;
    if (!ts.isIdentifier(callee)) return undefined;
    const binding = this.lookup(callee);
    if (binding === undefined) return undefined;
    if (ts.isFunctionDeclaration(binding)) return binding;
    if (ts.isVariableDeclaration(binding) && binding.initializer !== undefined) {
      const value = unwrap(binding.initializer);
      if (isFunctionNode(value)) return value;
      // `memo(Component)`, `forwardRef(fn)`: the wrapped function.
      if (ts.isCallExpression(value)) {
        const [first] = value.arguments;
        if (first !== undefined) {
          const inner = unwrap(first);
          if (isFunctionNode(inner)) return inner;
          if (ts.isIdentifier(inner)) return this.functionOf(inner);
        }
      }
    }
    return undefined;
  }

  /** The binding an identifier refers to, by lexical scope, across scanned imports. */
  private lookup(identifier: ts.Identifier): Binding | undefined {
    const name = identifier.text;
    for (let node: ts.Node = identifier; ; node = node.parent) {
      if (isFunctionNode(node)) {
        for (const parameter of node.parameters) {
          const found = bindingIn(parameter, parameter.name, name);
          if (found !== undefined) return found;
        }
      }
      if (
        (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node)) &&
        node.initializer !== undefined &&
        ts.isVariableDeclarationList(node.initializer)
      ) {
        for (const declaration of node.initializer.declarations) {
          const found = bindingIn(declaration, declaration.name, name);
          if (found !== undefined) return found;
        }
      }
      if (ts.isBlock(node) || ts.isSourceFile(node) || ts.isCaseClause(node)) {
        const found = this.statementBinding(node.statements, name);
        if (found !== undefined) return found;
      }
      if (ts.isSourceFile(node)) return undefined;
    }
  }

  private statementBinding(
    statements: ts.NodeArray<ts.Statement>,
    name: string,
  ): Binding | undefined {
    for (const statement of statements) {
      if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          const found = bindingIn(declaration, declaration.name, name);
          if (found !== undefined) return found;
        }
      }
      if (ts.isFunctionDeclaration(statement) && statement.name?.text === name) return statement;
      if (ts.isImportDeclaration(statement)) {
        const found = this.importBinding(statement, name);
        if (found !== undefined) return found;
      }
    }
    return undefined;
  }

  private importBinding(statement: ts.ImportDeclaration, name: string): Binding | undefined {
    const named = statement.importClause?.namedBindings;
    if (named === undefined || !ts.isNamedImports(named)) return undefined;
    const element = named.elements.find((candidate) => candidate.name.text === name);
    if (element === undefined) return undefined;
    const target = this.resolveModule(statement, statement.moduleSpecifier);
    return target === undefined
      ? undefined
      : this.exportBinding(target, (element.propertyName ?? element.name).text);
  }

  private exportBinding(source: ts.SourceFile, name: string): Binding | undefined {
    for (const statement of source.statements) {
      if (ts.isExportDeclaration(statement) && statement.exportClause !== undefined) {
        if (!ts.isNamedExports(statement.exportClause)) continue;
        const element = statement.exportClause.elements.find((item) => item.name.text === name);
        if (element === undefined) continue;
        const local = (element.propertyName ?? element.name).text;
        if (statement.moduleSpecifier === undefined) {
          return this.statementBinding(source.statements, local);
        }
        const target = this.resolveModule(statement, statement.moduleSpecifier);
        return target === undefined ? undefined : this.exportBinding(target, local);
      }
    }
    const found = this.statementBinding(source.statements, name);
    return found !== undefined && !ts.isBindingElement(found) && !ts.isParameter(found)
      ? found
      : undefined;
  }

  private resolveModule(from: ts.Node, specifier: ts.Expression): ts.SourceFile | undefined {
    if (!ts.isStringLiteral(specifier)) return undefined;
    const path = this.paths.get(from.getSourceFile());
    if (path === undefined) throw new Error('[viewport scan] import outside the scanned sources');
    const text = specifier.text;
    let base: string;
    if (text.startsWith('@/')) base = text.slice(2);
    else if (text.startsWith('.')) base = normalize(join(dirname(path), text));
    else return undefined;
    for (const candidate of [
      `${base}.ts`,
      `${base}.tsx`,
      join(base, 'index.ts'),
      join(base, 'index.tsx'),
    ]) {
      const source = this.sources.get(candidate);
      if (source !== undefined) return source;
    }
    return undefined;
  }

  /** A compile-time number and the named bindings it was reached through. */
  private constant(
    raw: ts.Expression,
  ): { value: number; names: readonly ConstantName[] } | undefined {
    const expression = unwrap(raw);
    if (ts.isNumericLiteral(expression)) return { value: Number(expression.text), names: [] };
    if (
      ts.isPrefixUnaryExpression(expression) &&
      expression.operator === ts.SyntaxKind.MinusToken
    ) {
      const inner = this.constant(expression.operand);
      return inner === undefined ? undefined : { ...inner, value: -inner.value };
    }
    if (ts.isIdentifier(expression)) {
      const binding = this.lookup(expression);
      if (binding === undefined || !isConstDeclaration(binding)) return undefined;
      if (binding.initializer === undefined) return undefined;
      const inner = this.constant(binding.initializer);
      if (inner === undefined) return undefined;
      const named = { file: this.where(binding).file, name: expression.text };
      return { value: inner.value, names: [named, ...inner.names] };
    }
    if (ts.isPropertyAccessExpression(expression) && ts.isIdentifier(expression.expression)) {
      const binding = this.lookup(expression.expression);
      if (binding === undefined || !isConstDeclaration(binding)) return undefined;
      if (binding.initializer === undefined) return undefined;
      const object = unwrap(binding.initializer);
      if (!ts.isObjectLiteralExpression(object)) return undefined;
      const property = object.properties.find(
        (item): item is ts.PropertyAssignment =>
          ts.isPropertyAssignment(item) && item.name.getText() === expression.name.text,
      );
      if (property === undefined) return undefined;
      const inner = this.constant(property.initializer);
      if (inner === undefined) return undefined;
      const named = { file: this.where(binding).file, name: expression.getText() };
      return { value: inner.value, names: [named, ...inner.names] };
    }
    if (ts.isBinaryExpression(expression) && ARITHMETIC.has(expression.operatorToken.kind)) {
      const left = this.constant(expression.left);
      const right = this.constant(expression.right);
      if (left === undefined || right === undefined) return undefined;
      const value = arithmetic(expression.operatorToken.kind, left.value, right.value);
      return value === undefined ? undefined : { value, names: [...left.names, ...right.names] };
    }
    if (ts.isCallExpression(expression)) {
      const callee = unwrap(expression.expression);
      if (!ts.isPropertyAccessExpression(callee) || callee.expression.getText() !== 'Math') {
        return undefined;
      }
      const parts = expression.arguments.map((argument) => this.constant(argument));
      const known = parts.filter((part) => part !== undefined);
      if (known.length !== parts.length) return undefined;
      const value = mathCall(
        callee.name.text,
        known.map((part) => part.value),
      );
      return value === undefined
        ? undefined
        : { value, names: known.flatMap((part) => part.names) };
    }
    return undefined;
  }

  /** A query argument's text, constants written in; anything else throws. */
  private text(raw: ts.Expression, call: ts.CallExpression): string {
    const expression = unwrap(raw);
    if (ts.isStringLiteral(expression) || ts.isNoSubstitutionTemplateLiteral(expression)) {
      return expression.text;
    }
    if (ts.isTemplateExpression(expression)) {
      return expression.templateSpans.reduce((query, span) => {
        const constant = this.constant(span.expression);
        if (constant === undefined) return this.unknownQuery(call);
        return `${query}${constant.value}${span.literal.text}`;
      }, expression.head.text);
    }
    if (ts.isIdentifier(expression)) {
      const binding = this.lookup(expression);
      if (binding !== undefined && isConstDeclaration(binding) && binding.initializer) {
        return this.text(binding.initializer, call);
      }
    }
    return this.unknownQuery(call);
  }

  private unknownQuery(call: ts.CallExpression): never {
    const { file, line } = this.where(call);
    throw new Error(`[viewport scan] matchMedia query is not a constant at ${file}:${line}`);
  }

  private isMatchMedia(raw: ts.Expression): boolean {
    const callee = unwrap(raw);
    if (ts.isIdentifier(callee)) {
      return callee.text === 'matchMedia' && this.lookup(callee) === undefined;
    }
    return (
      ts.isPropertyAccessExpression(callee) &&
      callee.name.text === 'matchMedia' &&
      ['window', 'globalThis'].includes(callee.expression.getText())
    );
  }
}

function bindingIn(owner: Binding, name: ts.BindingName, wanted: string): Binding | undefined {
  if (ts.isIdentifier(name)) return name.text === wanted ? owner : undefined;
  for (const element of name.elements) {
    if (!ts.isBindingElement(element)) continue;
    const found = bindingIn(element, element.name, wanted);
    if (found !== undefined) return found;
  }
  return undefined;
}

function isConstDeclaration(binding: Binding): binding is ts.VariableDeclaration {
  return (
    ts.isVariableDeclaration(binding) &&
    ts.isIdentifier(binding.name) &&
    ts.isVariableDeclarationList(binding.parent) &&
    (binding.parent.flags & ts.NodeFlags.Const) !== 0
  );
}

function arithmetic(kind: ts.SyntaxKind, left: number, right: number): number | undefined {
  if (kind === ts.SyntaxKind.PlusToken) return left + right;
  if (kind === ts.SyntaxKind.MinusToken) return left - right;
  if (kind === ts.SyntaxKind.AsteriskToken) return left * right;
  if (kind === ts.SyntaxKind.SlashToken) return left / right;
  return undefined;
}

function mathCall(method: string, values: readonly number[]): number | undefined {
  if (method === 'min') return Math.min(...values);
  if (method === 'max') return Math.max(...values);
  const [value] = values;
  if (value === undefined || values.length !== 1) return undefined;
  if (method === 'round') return Math.round(value);
  if (method === 'floor') return Math.floor(value);
  if (method === 'ceil') return Math.ceil(value);
  return undefined;
}
