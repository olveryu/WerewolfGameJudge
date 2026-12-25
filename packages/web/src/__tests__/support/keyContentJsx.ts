/**
 * Which classes sit inside each key, read from the JSX structure (not from class-name conventions).
 * Used by press.contract.test.ts. A class is content of key K when, in the TSX:
 *   1. it is on an element inside an element whose className names K, or
 *   2. it is rendered by a component used inside K's subtree (followed transitively), or
 *   3. it is passed into a slot rendered inside K: a component whose part inside K renders a prop as
 *      a child (`{children}`, `{item.trailing}`, `{icon}`), and a call site passes JSX in that prop
 *      (an attribute, a property of an object inside one, or children). A wrapper that forwards the
 *      prop (`trailing={trailing}`, `{...body}`, `tabList={props}`) is followed to its own callers.
 * A nested key's subtree belongs to the nested key. Each content class carries the literal
 * `variant` / `tone` / `size` of the call sites it came through.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import ts from 'typescript';

const CONTEXT_PROPS: ReadonlySet<string> = new Set(['variant', 'tone', 'size']);

type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement;
type ComponentFn = ts.FunctionDeclaration | ts.ArrowFunction | ts.FunctionExpression;

export interface ContentEntry {
  /** The call-site contexts (`variant=plain,onPress`) the class came through; '' for none. */
  readonly contexts: Set<string>;
  /** Where the class was first met (`file:line`). */
  readonly where: string;
}

/** key → (class inside it → entry). */
export type KeyContent = ReadonlyMap<string, Map<string, ContentEntry>>;

function tsxFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : tsxFiles(full);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.test.tsx') ? [full] : [];
  });
}

const isJsx = (node: ts.Node): node is JsxNode =>
  ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
const opening = (node: JsxNode): ts.JsxOpeningLikeElement =>
  ts.isJsxElement(node) ? node.openingElement : node;
const tagName = (node: JsxNode): string => opening(node).tagName.getText();
const attrs = (node: JsxNode): ts.JsxAttribute[] =>
  opening(node).attributes.properties.filter(ts.isJsxAttribute);

/** A same-file `const name = <non-function>` initializer (a class-name constant). */
function constIn(sourceFile: ts.SourceFile, name: string): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (
      found === undefined &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined &&
      !ts.isArrowFunction(node.initializer)
    ) {
      found = node.initializer;
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return found;
}

/** Every class token a className expression can produce (literals, template text, a same-file const). */
function classTokens(node: JsxNode): string[] {
  const attribute = attrs(node).find((a) => a.name.getText() === 'className');
  if (attribute?.initializer === undefined) return [];
  const out: string[] = [];
  const expanded = new Set<ts.Expression>();
  const visit = (x: ts.Node): void => {
    if (ts.isPropertyAccessExpression(x)) {
      // In `const ledger = sections.ledger`, only `sections` can reference a local binding.
      visit(x.expression);
      return;
    }
    if (ts.isIdentifier(x)) {
      const declared = constIn(x.getSourceFile(), x.text);
      if (declared !== undefined && !expanded.has(declared)) {
        expanded.add(declared);
        visit(declared);
      }
      return;
    }
    if (ts.isStringLiteral(x) || ts.isNoSubstitutionTemplateLiteral(x)) out.push(x.text);
    else if (ts.isTemplateExpression(x)) {
      out.push(x.head.text);
      for (const span of x.templateSpans) {
        visit(span.expression);
        out.push(span.literal.text);
      }
      return;
    }
    ts.forEachChild(x, visit);
  };
  visit(attribute.initializer);
  return out.flatMap((s) => s.split(/\s+/)).filter((t) => /^[a-z][\w-]*$/.test(t));
}

/** The call site's literal variant / tone / size (`?` when computed), and `onPress` when passed. */
function contextOf(node: JsxNode): string {
  const parts = attrs(node)
    .filter((a) => CONTEXT_PROPS.has(a.name.getText()))
    .map(
      (a) =>
        `${a.name.getText()}=${a.initializer !== undefined && ts.isStringLiteral(a.initializer) ? a.initializer.text : '?'}`,
    );
  if (attrs(node).some((a) => a.name.getText() === 'onPress')) parts.push('onPress');
  return parts.join(',');
}

const joinContext = (...parts: string[]): string => parts.filter((p) => p !== '').join(',');

export function jsxContent(srcRoot: string, keys: readonly string[]): KeyContent {
  const keySet: ReadonlySet<string> = new Set(keys);
  const sources = tsxFiles(srcRoot).map((file) =>
    ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    ),
  );
  const loc = (node: ts.Node): string => {
    const sf = node.getSourceFile();
    return `${relative(srcRoot, sf.fileName)}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  };

  const components = new Map<string, ComponentFn[]>();
  const addComponent = (name: string, fn: ComponentFn): void => {
    if (/^[A-Z]/.test(name)) components.set(name, [...(components.get(name) ?? []), fn]);
  };
  for (const sf of sources) {
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name !== undefined)
        addComponent(node.name.text, node);
      else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer !== undefined
      ) {
        let init: ts.Expression = node.initializer;
        // memo(), forwardRef()
        while (ts.isCallExpression(init) && init.arguments[0] !== undefined)
          init = init.arguments[0];
        if (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
          addComponent(node.name.text, init);
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  const fnOf = (node: ts.Node): { name: string; fn: ComponentFn } | undefined => {
    for (let p: ts.Node | undefined = node.parent; p !== undefined; p = p.parent) {
      for (const [name, fns] of components) {
        const fn = fns.find((f) => f === p);
        if (fn !== undefined) return { name, fn };
      }
    }
    return undefined;
  };
  const jsxIn = (node: ts.Node): JsxNode[] => {
    const out: JsxNode[] = [];
    const visit = (x: ts.Node): void => {
      if (isJsx(x)) out.push(x);
      ts.forEachChild(x, visit);
    };
    ts.forEachChild(node, visit);
    return out;
  };
  const keyOf = (node: JsxNode): string | undefined => classTokens(node).find((t) => keySet.has(t));
  const bodyOf = (fn: ComponentFn): ts.Node => fn.body ?? fn;
  /** Prop names a subtree renders as children, not entering nested keys. */
  const slotsIn = (node: ts.Node): Set<string> => {
    const names = new Set<string>();
    const visit = (x: ts.Node): void => {
      if (isJsx(x) && keyOf(x) !== undefined && x !== node) return;
      if (
        ts.isJsxExpression(x) &&
        x.expression !== undefined &&
        (ts.isJsxElement(x.parent) || ts.isJsxFragment(x.parent))
      ) {
        const e = x.expression;
        if (ts.isIdentifier(e)) names.add(e.text);
        else if (ts.isPropertyAccessExpression(e)) names.add(e.name.text);
        else if (ts.isBinaryExpression(e) && ts.isIdentifier(e.right)) names.add(e.right.text);
      }
      ts.forEachChild(x, visit);
    };
    ts.forEachChild(node, visit);
    return names;
  };

  const content = new Map(keys.map((k) => [k, new Map<string, ContentEntry>()]));
  const record = (key: string, cls: string, context: string, where: string): void => {
    const byClass = content.get(key);
    if (byClass === undefined) throw new Error(`jsxContent: ${key} is not a key`);
    const entry = byClass.get(cls) ?? { contexts: new Set<string>(), where };
    entry.contexts.add(context);
    byClass.set(cls, entry);
  };
  interface Ownership {
    readonly owner: string;
    readonly key: string;
    readonly slots: ReadonlySet<string>;
    readonly context: string;
  }
  const queue: Ownership[] = [];
  const queued = new Set<string>();
  /** Component `owner` renders `slots` inside `key`: its callers' JSX in those slots is content. */
  const own = (owner: string, key: string, slots: ReadonlySet<string>, context: string): void => {
    if (slots.size === 0) return;
    const id = `${owner}|${key}|${[...slots].sort().join(',')}|${context}`;
    if (queued.has(id)) return;
    queued.add(id);
    queue.push({ owner, key, slots, context });
  };
  const expanding = new Set<string>();
  /** Classes under `node` (not entering nested keys); components met there are expanded too. */
  const collect = (node: ts.Node, key: string, context: string): void => {
    const visit = (x: ts.Node): void => {
      if (isJsx(x)) {
        if (keyOf(x) !== undefined) return;
        for (const token of classTokens(x)) record(key, token, context, loc(x));
        const tag = tagName(x);
        const fns = /^[A-Z]\w*$/.test(tag) ? components.get(tag) : undefined;
        if (fns !== undefined && !expanding.has(tag)) {
          expanding.add(tag);
          const inner = joinContext(context, contextOf(x));
          for (const fn of fns) {
            collect(bodyOf(fn), key, inner);
            own(tag, key, slotsIn(bodyOf(fn)), context);
          }
          expanding.delete(tag);
        }
      }
      ts.forEachChild(x, visit);
    };
    visit(node);
  };

  for (const sf of sources) {
    for (const el of jsxIn(sf)) {
      const key = keyOf(el);
      if (key === undefined) continue;
      if (ts.isJsxElement(el)) for (const child of el.children) collect(child, key, '');
      const owner = fnOf(el);
      if (owner !== undefined) own(owner.name, key, slotsIn(el), '');
    }
  }
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const { owner, key, slots, context } = next;
    for (const sf of sources) {
      for (const el of jsxIn(sf)) {
        if (tagName(el) !== owner) continue;
        const site = joinContext(context, contextOf(el));
        const forwarded = new Set<string>();
        if (slots.has('children') && ts.isJsxElement(el)) {
          for (const child of el.children) {
            collect(child, key, site);
            if (
              ts.isJsxExpression(child) &&
              child.expression !== undefined &&
              ts.isIdentifier(child.expression)
            )
              forwarded.add(child.expression.text);
          }
        }
        const wrapper = fnOf(el);
        const propsParam = wrapper?.fn.parameters[0]?.name;
        if (opening(el).attributes.properties.some(ts.isJsxSpreadAttribute)) {
          for (const slot of slots) if (slot !== 'children') forwarded.add(slot);
        }
        for (const attribute of attrs(el)) {
          if (attribute.initializer === undefined) continue;
          const expression = ts.isJsxExpression(attribute.initializer)
            ? attribute.initializer.expression
            : undefined;
          if (
            expression !== undefined &&
            propsParam !== undefined &&
            ts.isIdentifier(propsParam) &&
            ts.isIdentifier(expression) &&
            expression.text === propsParam.text
          ) {
            for (const slot of slots) if (slot !== 'children') forwarded.add(slot);
          }
          const visit = (x: ts.Node, slot: string): void => {
            const here = ts.isPropertyAssignment(x) ? x.name.getText() : slot;
            if (isJsx(x)) {
              if (slots.has(here)) collect(x, key, site);
              return;
            }
            if (
              slots.has(here) &&
              ts.isIdentifier(x) &&
              (ts.isPropertyAssignment(x.parent) ||
                ts.isJsxExpression(x.parent) ||
                ts.isShorthandPropertyAssignment(x.parent))
            )
              forwarded.add(x.text);
            ts.forEachChild(x, (y) => {
              visit(y, here);
            });
          };
          visit(attribute.initializer, attribute.name.getText());
        }
        if (wrapper !== undefined && forwarded.size > 0) own(wrapper.name, key, forwarded, site);
      }
    }
  }
  return content;
}
