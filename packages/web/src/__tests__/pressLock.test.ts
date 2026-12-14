/**
 * The press and page-change locks are community lint rules (docs/DESIGN.md「按键」, plan §3.4/§3.6):
 * Stylelint for the sheets, ESLint `no-restricted-syntax` / `no-restricted-imports` for TSX. These
 * fixtures run the repository's own configs on probe code: each bad spelling must be reported and
 * each good one must not, so a config edit that quietly drops a lock turns this red.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ESLint, Linter } from 'eslint';
import stylelint from 'stylelint';
import tseslint from 'typescript-eslint';
import { beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DIALOG_PRIMITIVES } from '@/components/dialogParts.mjs';
import { PRESS_SELECTORS } from '@/components/pressSelectors.mjs';

const REPO_ROOT = join(import.meta.dirname, '../../../..');
const PRESS_PREFIX = 'docs/DESIGN.md「按键」';

async function stylelintRules(file: string, code: string): Promise<string[]> {
  const { results } = await stylelint.lint({
    code,
    codeFilename: join(REPO_ROOT, file),
    configFile: join(REPO_ROOT, 'stylelint.config.mjs'),
  });
  return results.flatMap((result) => result.warnings.map((warning) => warning.rule));
}

const PAGE_SHEET = 'packages/web/src/routes/home/HomePage.css';
const PRESS_SHEET = 'packages/web/src/components/press.css';

describe('Stylelint press and page-change locks', () => {
  const BAD: readonly (readonly [string, string, string, string])[] = [
    [
      'a state rule paints a key',
      PAGE_SHEET,
      '.home-card[aria-current="page"] { background-color: var(--color-surface); }',
      'rule-selector-property-disallowed-list',
    ],
    [
      'a hover rule moves a key',
      PAGE_SHEET,
      '.home-card:hover { translate: 0 -1px; }',
      'rule-selector-property-disallowed-list',
    ],
    [
      'a key behind :where()',
      PAGE_SHEET,
      ':where(.badge) { color: var(--color-text); }',
      'rule-selector-property-disallowed-list',
    ],
    [
      'a key under a parent',
      PAGE_SHEET,
      '.wrap > .chip { background-color: var(--color-surface); }',
      'rule-selector-property-disallowed-list',
    ],
    [
      'a sheet selects [data-press]',
      PAGE_SHEET,
      '[data-press] { opacity: 1; }',
      'selector-attribute-name-disallowed-list',
    ],
    [
      'a sheet writes a private press property',
      PAGE_SHEET,
      '.home-card { --_press-fill: var(--color-surface); }',
      'property-disallowed-list',
    ],
    [
      'a sheet selects :active',
      PAGE_SHEET,
      '.home-link:active { color: var(--color-text); }',
      'selector-pseudo-class-disallowed-list',
    ],
    [
      'a class names a press state',
      PAGE_SHEET,
      '.home-link-pressed { color: var(--color-text); }',
      'selector-class-pattern',
    ],
    [
      'a page names a view transition group',
      PAGE_SHEET,
      '.home-link { view-transition-name: home; }',
      'property-disallowed-list',
    ],
    [
      'a page styles a view transition pseudo-element',
      PAGE_SHEET,
      '::view-transition-old(page) { opacity: 0; }',
      'selector-pseudo-element-disallowed-list',
    ],
    [
      'a page selects the page change type',
      PAGE_SHEET,
      ':root:active-view-transition-type(page-forward) .home-main { opacity: 1; }',
      'selector-pseudo-class-disallowed-list',
    ],
    [
      'the press sheet selects a running view transition',
      PRESS_SHEET,
      'html:active-view-transition [data-press] { --_press-duration: initial; }',
      'selector-pseudo-class-disallowed-list',
    ],
    [
      'a page sheet selects the button element',
      PAGE_SHEET,
      'button { color: var(--color-text); }',
      'selector-disallowed-list',
    ],
    [
      'the press sheet selects a shared component class',
      PRESS_SHEET,
      '@media (forced-colors: active) { .chip:active { outline-color: Highlight; } }',
      'selector-disallowed-list',
    ],
    [
      'the page transition sheet selects :active',
      'packages/web/src/app/pageTransition.css',
      '.app-page:active { min-block-size: 100dvh; }',
      'selector-pseudo-class-disallowed-list',
    ],
  ];

  it.each(BAD)('reports %s', async (_name, file, code, rule) => {
    expect(await stylelintRules(file, code)).toContain(rule);
  });

  const GOOD: readonly (readonly [string, string, string])[] = [
    [
      "a key's base rule sets its resting fill",
      PAGE_SHEET,
      '.home-card { --rest-fill: var(--color-surface); }',
    ],
    [
      'an app-wide overlay names its group',
      'packages/web/src/components/AppToaster.css',
      '.app-toaster-probe { view-transition-name: toast; view-transition-class: page-overlay; }',
    ],
    [
      // The forced-colours press ring covers every native key, with or without a key class.
      'the press sheet selects the button element',
      PRESS_SHEET,
      '@media (forced-colors: active) { :is(button, a[href]):active:not(:disabled) { outline-color: Highlight; } }',
    ],
    [
      'the page transition sheet styles the groups',
      'packages/web/src/app/pageTransition.css',
      '::view-transition-group(.page-probe) { animation: none; }',
    ],
    [
      'the page transition sheet selects the page change type',
      'packages/web/src/app/pageTransition.css',
      'html:active-view-transition-type(page-forward) .app-page { min-block-size: 100dvh; }',
    ],
  ];

  it.each(GOOD)('accepts %s', async (_name, file, code) => {
    expect(await stylelintRules(file, code)).toEqual([]);
  });

  it('prefixes every press report with the design rule it enforces', async () => {
    const { results } = await stylelint.lint({
      code: '.home-card:hover { translate: 0 -1px; }',
      codeFilename: join(REPO_ROOT, PAGE_SHEET),
      configFile: join(REPO_ROOT, 'stylelint.config.mjs'),
    });
    const texts = results.flatMap((result) => result.warnings.map((warning) => warning.text));
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) expect(text.startsWith(PRESS_PREFIX)).toBe(true);
  });
});

/**
 * The rule a file actually gets from eslint.config.mjs (flat config replaces a rule per block), run
 * alone on probe code with the TypeScript parser: the type-aware rules stay out of the fixture.
 */
const eslint = new ESLint({ cwd: REPO_ROOT });

const RULE_LEVEL = z.union([z.literal(['off', 'warn', 'error']), z.literal([0, 1, 2])]);
/** The part of ESLint's calculated config the probes read (its API returns it untyped). */
const CALCULATED_RULES = z.looseObject({
  rules: z.record(z.string(), z.union([RULE_LEVEL, z.tuple([RULE_LEVEL], z.unknown())])),
});

async function ruleFor(file: string, rule: string): Promise<Linter.RuleEntry> {
  const calculated: unknown = await eslint.calculateConfigForFile(join(REPO_ROOT, file));
  const entry = CALCULATED_RULES.parse(calculated).rules[rule];
  if (entry === undefined) throw new Error(`${file} gets no ${rule} from eslint.config.mjs`);
  return entry;
}

function lintWith(rule: string, entry: Linter.RuleEntry, code: string): string[] {
  return new Linter()
    .verify(
      code,
      [
        {
          files: ['**/*.tsx'],
          languageOptions: {
            parser: tseslint.parser,
            parserOptions: { ecmaFeatures: { jsx: true } },
          },
          rules: { [rule]: entry },
        },
      ],
      { filename: join(REPO_ROOT, 'packages/web/src/PressProbe.tsx') },
    )
    .map((message) => {
      if (message.fatal === true) throw new Error(`probe does not parse: ${message.message}`);
      return message.message;
    });
}

const PAGE_FILE = 'packages/web/src/routes/home/HomePage.tsx';

/** The probe expressions, each a JSX child of one fragment (plan §3.4「探针」, QA r1 L3). */
const BAD_JSX: readonly (readonly [string, string])[] = [
  ['a router Link with a key class', '<Link to="/x" className="home-card">a</Link>'],
  ['a conditional key class', "<summary className={on ? 'disclosure-summary' : 'x'}>s</summary>"],
  ['a key class in a template', "<label className={`music-random ${on ? 'x' : ''}`}>l</label>"],
  [
    'an opacity Pressable around a key face',
    '<Pressable><span className="sheriff-ballot-choice">b</span></Pressable>',
  ],
  ['an inline --press-*', "<span style={{ '--press-fill': 'red' }} />"],
  ['an inline --_press-*', "<span style={{ '--_press-lift': '0px' }} />"],
  [
    'an opacity Pressable, key face behind &&',
    '<Pressable>{on && <span className="sheriff-ballot-choice">b</span>}</Pressable>',
  ],
  [
    'an opacity Pressable, key face behind ?:',
    '<Pressable>{on ? <span className="picker-option">p</span> : null}</Pressable>',
  ],
  [
    'a face Pressable around a non-key',
    '<Pressable pressFeedback="face"><span className="other">c</span></Pressable>',
  ],
  [
    'a face Pressable, non-key behind &&',
    '<Pressable pressFeedback="face">{on && <span className="other">c</span>}</Pressable>',
  ],
  [
    'pressFeedback as an expression',
    '<Pressable pressFeedback={\'face\'}><span className="sheriff-ballot-choice">b</span></Pressable>',
  ],
  [
    'data-press inside a spread',
    '<button type="button" {...{ \'data-press\': true }} className="chip">c</button>',
  ],
  ['a native button with a key class', '<button type="button" className="chip">c</button>'],
  [
    'an Ark tab trigger with a key class',
    '<ArkTabs.Trigger value="a" className="tab">t</ArkTabs.Trigger>',
  ],
  [
    'an Ark segment item with a key class',
    '<SegmentGroup.Item value="a" className="tab">s</SegmentGroup.Item>',
  ],
  [
    "a face child's key class through a constant",
    '<Pressable pressFeedback="face"><span className={CELL_CLASS}>u</span></Pressable>',
  ],
];

const GOOD_JSX: readonly (readonly [string, string])[] = [
  ['a key with data-press', '<Link to="/x" className="home-card" data-press>a</Link>'],
  ['a span with a key class', '<span className="decrypto-judge-row">r</span>'],
  [
    'a face Pressable around a key',
    '<Pressable pressFeedback="face"><span className="sheriff-ballot-choice">b</span></Pressable>',
  ],
  [
    'an opacity Pressable around a non-key',
    '<Pressable><span className="other">b</span></Pressable>',
  ],
  ['an inline --rest-*', "<span className=\"appearance-cell\" style={{ '--rest-shadow': 'x' }} />"],
  ['a class sharing a key prefix', '<a className="button-row">x</a>'],
  [
    'a face Pressable, key behind &&',
    '<Pressable pressFeedback="face">{on && <span className="home-card">h</span>}</Pressable>',
  ],
  [
    'a face Pressable around the summary chevron',
    '<Pressable pressFeedback="face"><span className="room-game-summary-chevron">v</span></Pressable>',
  ],
  [
    'an Ark ItemText with a key class',
    '<SegmentGroup.ItemText className="tab">l</SegmentGroup.ItemText>',
  ],
  [
    'a face child, key class in a template',
    '<Pressable pressFeedback="face"><span className={`appearance-cell ${CONCENTRIC}`}>u</span></Pressable>',
  ],
  [
    'a face child, conditional template or literal',
    '<Pressable pressFeedback="face"><span className={on ? `appearance-cell ${CONCENTRIC}` : \'appearance-cell\'}>g</span></Pressable>',
  ],
];

function probe(child: string): string {
  return `const CONCENTRIC = 'avatar-concentric';
const CELL_CLASS = \`appearance-cell \${CONCENTRIC}\`;
export function PressProbe({ on }: { on: boolean }) {
  return <>${child}</>;
}`;
}

// Loading eslint.config.mjs (every plugin) is the slow part; ESLint keeps it for the later calls.
const CONFIG_LOAD_TIMEOUT_MS = 60_000;
beforeAll(async () => {
  await eslint.calculateConfigForFile(join(REPO_ROOT, PAGE_FILE));
}, CONFIG_LOAD_TIMEOUT_MS);

describe('ESLint press lock', () => {
  it.each(BAD_JSX)('reports %s', async (_name, child) => {
    const entry = await ruleFor(PAGE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, probe(child)).length).toBeGreaterThan(0);
  });

  it.each(GOOD_JSX)('accepts %s', async (_name, child) => {
    const entry = await ruleFor(PAGE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, probe(child))).toEqual([]);
  });

  // Every block that repeats no-restricted-syntax carries the press selectors.
  it.each([
    PAGE_FILE,
    'packages/web/src/components/Button.tsx',
    'packages/web/src/scene/SceneCanvas.tsx',
    'packages/web/src/routes/admin/AdminPage.tsx',
    'packages/web/src/components/avatar/AccountAvatar.tsx',
  ])('applies every press selector to %s', async (file) => {
    const entry = await ruleFor(file, 'no-restricted-syntax');
    const selectors = (Array.isArray(entry) ? entry.slice(1) : []).flatMap((option: unknown) =>
      typeof option === 'object' && option !== null && 'selector' in option
        ? [String(option.selector)]
        : [],
    );
    for (const { selector } of PRESS_SELECTORS) expect(selectors).toContain(selector);
  });
});

describe('ESLint: no page title in a dialog', () => {
  it.each([
    'packages/web/src/components/AppDialog.tsx',
    'packages/web/src/components/BottomSheet.tsx',
    'packages/web/src/components/PanelDialog.tsx',
  ])('keeps ScreenHeader out of %s', async (file) => {
    const entry = await ruleFor(file, 'no-restricted-imports');
    const code =
      "import { ScreenHeader } from '@/components/ScreenHeader';\nexport { ScreenHeader };";
    expect(lintWith('no-restricted-imports', entry, code).length).toBeGreaterThan(0);
  });

  it('lets a page import ScreenHeader', async () => {
    const entry = await ruleFor(PAGE_FILE, 'no-restricted-imports');
    const code =
      "import { ScreenHeader } from '@/components/ScreenHeader';\nexport { ScreenHeader };";
    expect(lintWith('no-restricted-imports', entry, code)).toEqual([]);
  });
});

describe('ESLint: one page change boundary', () => {
  const importOf = (name: string) => `import { ${name} } from 'react';\nexport { ${name} };`;

  it.each([
    [PAGE_FILE, 'ViewTransition'],
    [PAGE_FILE, 'addTransitionType'],
    ['packages/web/src/app/AppRoot.tsx', 'addTransitionType'],
    ['packages/web/src/app/pageTransition.ts', 'ViewTransition'],
  ])('keeps %s from importing %s', async (file, name) => {
    const entry = await ruleFor(file, 'no-restricted-imports');
    expect(lintWith('no-restricted-imports', entry, importOf(name)).length).toBeGreaterThan(0);
  });

  it.each([
    ['packages/web/src/app/AppRoot.tsx', 'ViewTransition'],
    ['packages/web/src/app/pageTransition.ts', 'addTransitionType'],
  ])('lets %s import %s', async (file, name) => {
    const entry = await ruleFor(file, 'no-restricted-imports');
    expect(lintWith('no-restricted-imports', entry, importOf(name))).toEqual([]);
  });

  // React Router's opt-in and the DOM call would start a second, untyped page transition.
  const SECOND_TRANSITIONS: readonly (readonly [string, string])[] = [
    ['<Link viewTransition>', 'export const L = () => <Link to="/" viewTransition />;'],
    ['navigate(to, { viewTransition })', "navigate('/', { viewTransition: true });"],
    ['document.startViewTransition()', 'document.startViewTransition(() => {});'],
    ['a startViewTransition reference', 'const start = document.startViewTransition;'],
    ['a destructured startViewTransition', 'const { startViewTransition } = document;'],
    ['a computed startViewTransition', "document['startViewTransition'](() => {});"],
    ['a quoted viewTransition option', "navigate('/', { 'viewTransition': true });"],
  ];
  const PAGE_CHANGE_REPORT = 'The page change has one boundary';

  it.each(
    [
      PAGE_FILE,
      'packages/web/src/components/Button.tsx',
      'packages/web/src/scene/SceneCanvas.tsx',
      'packages/web/src/routes/admin/AdminPage.tsx',
      'packages/web/src/components/avatar/AccountAvatar.tsx',
      'packages/web/src/app/AppRoot.tsx',
      'packages/web/src/app/pageTransition.ts',
    ].flatMap((file) => SECOND_TRANSITIONS.map(([name, code]) => [file, name, code] as const)),
  )('keeps %s from starting a transition through %s', async (file, _name, code) => {
    const entry = await ruleFor(file, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, code)).toContainEqual(
      expect.stringContaining(PAGE_CHANGE_REPORT),
    );
  });

  it.each([PAGE_FILE, 'packages/web/src/app/AppRoot.tsx'])(
    'keeps %s from importing useViewTransitionState',
    async (file) => {
      const entry = await ruleFor(file, 'no-restricted-imports');
      const code =
        "import { useViewTransitionState } from 'react-router';\nexport { useViewTransitionState };";
      expect(lintWith('no-restricted-imports', entry, code)).toContainEqual(
        expect.stringContaining(PAGE_CHANGE_REPORT),
      );
    },
  );

  it('lets a page navigate without opting in', async () => {
    const entry = await ruleFor(PAGE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, "navigate('/', { replace: true });")).toEqual(
      [],
    );
  });
});

describe('ESLint: dialog part classes', () => {
  const PRIMITIVE_FILE = 'packages/web/src/features/assistant/components/AssistantWindow.tsx';
  const part = (jsx: string) => `export const P = () => <>${jsx}</>;`;
  const PART_REPORT = 'components/dialogParts.mjs';
  /** An Ark stacking part opened in JSX (`<AppDialog.Content …>`). */
  const JSX_PART = z.object({
    type: z.literal('JSXOpeningElement'),
    name: z.object({
      type: z.literal('JSXMemberExpression'),
      object: z.object({ name: z.string().regex(/^App(Dialog|Drawer)$/) }),
      property: z.object({ name: z.enum(['Content', 'Positioner', 'Backdrop']) }),
    }),
    attributes: z.array(z.unknown()),
  });
  /** A `className="…"` string literal. */
  const CLASS_LITERAL = z.object({
    type: z.literal('JSXAttribute'),
    name: z.object({ name: z.literal('className') }),
    value: z.object({ type: z.literal('Literal'), value: z.string() }),
  });

  it.each([
    ['an unlisted class', '<AppDialog.Content className="probe-window" />'],
    ['an unlisted positioner class', '<AppDialog.Positioner className="probe-positioner" />'],
    ['an unlisted drawer class', '<AppDrawer.Content placement="bottom" className="probe" />'],
    ['a computed class', '<AppDialog.Backdrop className={on ? "media-viewer" : "x"} />'],
    [
      'a class on an asChild child',
      '<AppDialog.Content asChild><section className="probe" /></AppDialog.Content>',
    ],
    ['a spread class', '<AppDialog.Content {...{ className: "probe" }} />'],
    ['an unlisted attribute', '<AppDialog.Positioner id="probe" />'],
  ])('reports %s on an AppDialog part', async (_name, jsx) => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, part(jsx))).toContainEqual(
      expect.stringContaining(PART_REPORT),
    );
  });

  it.each([
    ['the stack index', '<AppDialog.Content style={{ "--layer-index": 9 }} />'],
    ['the copied stack index', '<div style={{ "--z-index": 9 }} />'],
    ['the overlay base', '<div style={{ "--layer-overlay": 9 }} />'],
  ])('reports %s set inline', async (_name, jsx) => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, part(jsx))).toContainEqual(
      expect.stringContaining('overlays stack there alone'),
    );
  });

  it.each([
    ['an alias', 'const Content = AppDialog.Content;\nexport const P = () => <Content />;'],
    ['a destructure', 'const { Positioner } = AppDrawer;\nexport const P = () => <Positioner />;'],
    ['a computed member', 'const part = AppDialog["Content"];\nexport { part };'],
  ])('reports %s of AppDialog', async (_name, code) => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, code)).toContainEqual(
      expect.stringContaining('JSX member name'),
    );
  });

  it.each([
    [
      'a renamed import',
      'import { AppDialog as D } from \'@/components/AppDialog\';\nexport const P = () => <D.Content className="probe" asChild><div className="x" /></D.Content>;',
    ],
    [
      'a swapped import',
      "import { AppDrawer as AppDialog } from '@/components/AppDialog';\nexport const P = () => <AppDialog.Title />;",
    ],
    [
      'a namespace import',
      "import * as M from '@/components/AppDialog';\nexport const P = () => <M.AppDialog.Content className=\"probe\" {...{ id: 'x' }} />;",
    ],
    [
      'a relative namespace import',
      "import * as M from '../../../components/AppDialog';\nexport const P = () => <M.AppDrawer.Content />;",
    ],
    ['a namespace re-export', "export * as M from '@/components/AppDialog';"],
    ['a re-export of everything', "export * from '../../../components/AppDialog';"],
    [
      'a dynamic import',
      "export const load = async () => (await import('@/components/AppDialog')).AppDialog;",
    ],
  ])('reports %s of the AppDialog module', async (_name, code) => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, code)).toContainEqual(
      expect.stringContaining('is not held to the dialog part checks'),
    );
  });

  it('accepts AppDialog and AppDrawer imported by name', async () => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    const code =
      'import { AppDialog, AppDrawer, type DrawerPlacement } from \'@/components/AppDialog\';\nexport const P = () => <><AppDialog.Content className="assistant-window" /><AppDrawer.Title /></>;\nexport type Q = DrawerPlacement;';
    expect(lintWith('no-restricted-syntax', entry, code)).toEqual([]);
  });

  it('accepts AppDialog and AppDrawer in type queries', async () => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    const code =
      "import type { ComponentProps } from 'react';\nimport type { AppDialog, AppDrawer } from '@/components/AppDialog';\nexport type D = typeof AppDialog;\nexport type C = ComponentProps<typeof AppDrawer.Content>;";
    expect(lintWith('no-restricted-syntax', entry, code)).toEqual([]);
  });

  it.each([
    ['a listed class', '<AppDialog.Content className="assistant-window" />'],
    ['asChild on a title', '<AppDialog.Title asChild><h1 className="probe" /></AppDialog.Title>'],
    [
      'the registered part attributes',
      '<AppDialog.Content className="assistant-window" motion="pop" aria-label="x" data-testid="t" style={{ "--assistant-keyboard-height": "0px" }} />',
    ],
    ['a part with no class', '<AppDialog.Positioner placement="fill" />'],
    ['a class on a title', '<AppDialog.Title className="assistant-title" />'],
  ])('accepts %s', async (_name, jsx) => {
    const entry = await ruleFor(PRIMITIVE_FILE, 'no-restricted-syntax');
    expect(lintWith('no-restricted-syntax', entry, part(jsx))).toEqual([]);
  });
  it.each(Object.entries(DIALOG_PRIMITIVES))(
    'registers only the part classes %s renders',
    async (file, { partClasses }) => {
      const rendered = new Set<string>();
      const source = await readFile(join(REPO_ROOT, file), 'utf8');
      const linter = new Linter();
      linter.verify(
        source,
        [
          {
            files: ['**/*.tsx'],
            languageOptions: {
              parser: tseslint.parser,
              parserOptions: { ecmaFeatures: { jsx: true } },
            },
          },
        ],
        join(REPO_ROOT, file),
      );
      const ast = linter.getSourceCode().ast;
      const visit = (node: unknown): void => {
        if (typeof node !== 'object' || node === null) return;
        const parsed = JSX_PART.safeParse(node);
        if (parsed.success) {
          for (const attribute of parsed.data.attributes) {
            const literal = CLASS_LITERAL.safeParse(attribute);
            if (literal.success) rendered.add(literal.data.value.value);
          }
        }
        // ESLint links every node to its `parent`; walk down only.
        for (const [key, child] of Object.entries(node)) {
          if (key === 'parent') continue;
          if (Array.isArray(child)) child.forEach(visit);
          else visit(child);
        }
      };
      visit(ast);
      expect([...rendered].sort()).toEqual([...partClasses].sort());
    },
  );
});
