import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

import {
  estimateTokens,
  findProvenancePhrasing,
  parseFrontmatter,
  validate,
} from './validate-agent-files.mjs';

const VALIDATOR_PATH = fileURLToPath(new URL('./validate-agent-files.mjs', import.meta.url));

test('knowledge registration, local evidence and replacement history are checked together', async (t) => {
  const decision = (id, next) => `# ${id} Choice
- 状态：${next ? 'Superseded' : 'Accepted'}
- 替代为：${next ? `[${next}](${next}.md)` : '无'}
- 背景：context
- 方案：retain or change
- 决策：retain
- 取舍：cost
- 不变量：rule
- 重评：trigger
- 证据：[test](../../test.ts)`;
  const first = 'docs/adr/ADR-001.md';
  const last = 'docs/adr/ADR-002.md';
  const card = 'docs/primitives/P-TEST.md';
  const index = 'docs/README.md';
  const files = {
    ...passingFiles(),
    'test.ts': '',
    [index]: `## Primitives
- [P-TEST](primitives/P-TEST.md)
## ADR
[template](adr/template.md)
- [ADR-001](adr/ADR-001.md)
- [ADR-002](adr/ADR-002.md)`,
    'docs/adr/template.md': 'template',
    [first]: decision('ADR-001', 'ADR-002'),
    [last]: decision('ADR-002'),
    [card]: `# P-TEST Card
- 适用：when
- 不适用：unless
- 约束：rule
- 实现：[source](../../test.ts)
- 范例：[example](../../test.ts)
- 验证：[test](../../test.ts)
- 决策：[ADR-001](../adr/ADR-001.md)`,
  };
  const root = await makeTree(t, files);
  assert.deepEqual(validate(root).failures, []);
  for (const [file, text, reason] of [
    [index, files[index].replace('- [P-TEST](primitives/P-TEST.md)', ''), 'registration'],
    [last, decision('ADR-001'), 'Duplicate ID'],
    [last, files[last].replace('Accepted', 'Done'), 'Invalid status'],
    [first, files[first].replace('[ADR-002](ADR-002.md)', '无'), 'Missing successor'],
    [first, decision('ADR-001', 'ADR-003'), 'Invalid successor'],
    [last, decision('ADR-002', 'ADR-001'), 'cycle'],
    [last, files[last].replace('../../test.ts', '../../gone.ts'), 'local evidence'],
    [card, files[card].replace('ADR-001.md', 'ADR-002.md'), 'ID reference'],
    [card, files[card].replace('../../test.ts', '../../gone.ts'), 'Bad reference'],
  ]) {
    await writeFile(path.join(root, file), text);
    assert.ok(
      validate(root).failures.some(({ message }) => message.includes(reason)),
      reason,
    );
    await writeFile(path.join(root, file), files[file]);
  }
});

test('neighboring task routes remain discoverable and maintained anchors exist', async () => {
  const instructions = await readFile('AGENTS.md', 'utf8');
  const map = await readFile('docs/agent-config.md', 'utf8');
  for (const [intent, skill] of [
    ['playable integration', 'new-game'],
    ['preset', 'new-board'],
    ['read-only audit', 'review-werewolf-addition'],
    ['Functional Playwright', 'new-e2e-spec'],
    ['Remote CI', 'ci-recovery'],
    ['Manual local feedback', 'engineering-feedback'],
  ]) {
    assert.ok(
      instructions.split('\n').some((line) => line.includes(`${intent}: \`${skill}\``)),
      intent,
    );
    assert.ok(
      (await readFile(`.agents/skills/${skill}/SKILL.md`, 'utf8')).includes(`name: ${skill}`),
    );
  }
  for (const [text, directory] of [
    [instructions, '.'],
    [map, 'docs'],
  ]) {
    for (const [, file, slug] of text.matchAll(/\]\(([^)#]+\.md)#([^)]+)\)/g)) {
      const target = await readFile(path.resolve(directory, file), 'utf8');
      const headings = [...target.matchAll(/^#+ (.+)$/gm)].map(([, heading]) =>
        heading
          .trim()
          .toLowerCase()
          .replace(/[^\p{L}\p{N} -]/gu, '')
          .replaceAll(' ', '-'),
      );
      assert.ok(headings.includes(slug), `${file}#${slug}`);
    }
  }
});

async function makeTree(t, files) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'validate-agent-files-'));
  t.onTestFinished(() => rm(root, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content, 'utf8');
  }
  return root;
}

function skillBody(name, extra = '') {
  return `---\nname: ${name}\ndescription: A short description for ${name}.\n---\n\n# ${name}\n\nBody text.${extra}\n`;
}

function passingFiles() {
  return {
    'AGENTS.md': '# Root rules\n\nShort global rules.\n',
    'packages/game-engine/AGENTS.md': '# Engine rules\n\nShort engine rules.\n',
    'skills/example-skill/SKILL.md': skillBody('example-skill'),
  };
}

function runCli(root) {
  try {
    const stdout = execFileSync(process.execPath, [VALIDATOR_PATH, root], { encoding: 'utf8' });
    return { status: 0, stdout };
  } catch (error) {
    return { status: error.status, stdout: error.stdout?.toString() ?? '' };
  }
}

test('estimateTokens is deterministic and counts CJK characters individually', () => {
  assert.equal(estimateTokens('hello world'), 2);
  assert.equal(estimateTokens('hello world'), 2);
  assert.equal(estimateTokens('你好世界'), 4);
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('a-b'), 3);
});

test('parseFrontmatter requires byte-0 start and parses flat scalars', () => {
  const parsed = parseFrontmatter(skillBody('example-skill'));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data.name, 'example-skill');
  assert.equal(parsed.body.trim(), '# example-skill\n\nBody text.');
  assert.equal(parseFrontmatter('\n---\nname: x\n---\n').ok, false);
  assert.equal(parseFrontmatter('---\nname: x\n').ok, false);
});

test('passing tree: no failures, no warnings, no duplicate headings', async (t) => {
  const root = await makeTree(t, passingFiles());
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.duplicateHeadings, []);
  assert.equal(runCli(root).status, 0);
});

test('root budget counts an unterminated last line', async (t) => {
  const lines = Array.from({ length: 66 }, (_, i) => `line ${i + 1}`).join('\n');
  const root = await makeTree(t, { ...passingFiles(), 'AGENTS.md': lines });
  const result = validate(root);
  assert.ok(result.failures.some((f) => f.check === 'budget' && f.file === 'AGENTS.md'));
  assert.equal(runCli(root).status, 1);
});

test('dense text cannot bypass the base policy by increasing candidate limits', async (t) => {
  const content = ' agent'.repeat(1601);
  const root = await makeTree(t, {
    ...passingFiles(),
    'AGENTS.md': content,
    'scripts/agent-budget.mjs': 'process.exit(0)',
  });
  assert.ok(validate(root).failures.some((f) => f.message.includes('1601 tokens')));
  const policy = fileURLToPath(new URL('./agent-budget.mjs', import.meta.url));
  assert.throws(() =>
    execFileSync(process.execPath, [policy], { cwd: root, input: content, stdio: 'pipe' }),
  );
});

test('over-budget root AGENTS.md fails on bytes (>32768)', async (t) => {
  const content = `# Root\n\n${'x'.repeat(33000)}\n`;
  const root = await makeTree(t, { ...passingFiles(), 'AGENTS.md': content });
  const result = validate(root);
  assert.ok(result.failures.some((f) => f.message.includes('bytes')));
});

test('nested AGENTS.md over 100 lines fails', async (t) => {
  const lines = Array.from({ length: 101 }, (_, i) => `line ${i + 1}`).join('\n') + '\n';
  const root = await makeTree(t, {
    ...passingFiles(),
    'packages/api-worker/AGENTS.md': lines,
  });
  const result = validate(root);
  assert.ok(
    result.failures.some((f) => f.check === 'budget' && f.file === 'packages/api-worker/AGENTS.md'),
  );
});

test('bad frontmatter key fails', async (t) => {
  const bad =
    '---\nname: example-skill\ndescription: ok.\napplyTo: "**"\n---\n\n# example-skill\n\nBody.\n';
  const root = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': bad,
  });
  const result = validate(root);
  assert.ok(
    result.failures.some((f) => f.check === 'frontmatter' && f.message.includes('applyTo')),
  );
});

test('frontmatter name mismatch, bad name, and over-long description fail', async (t) => {
  const mismatch = skillBody('other-name');
  const root = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': mismatch,
  });
  assert.ok(validate(root).failures.some((f) => f.message.includes('does not equal folder name')));

  const badName = '---\nname: Bad_Name\ndescription: ok.\n---\n\n# Bad\n\nBody.\n';
  const root2 = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': badName,
  });
  assert.ok(validate(root2).failures.some((f) => f.message.includes('does not match')));

  const longDescription = `---\nname: example-skill\ndescription: ${'x'.repeat(1025)}\n---\n\n# example-skill\n\nBody.\n`;
  const root3 = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': longDescription,
  });
  assert.ok(validate(root3).failures.some((f) => f.message.includes('description is 1025 chars')));
});

test('frontmatter is not required on AGENTS.md files', async (t) => {
  const root = await makeTree(t, passingFiles());
  const result = validate(root);
  assert.deepEqual(result.failures, []);
});

test('SKILL.md over 500 lines fails; body at 5000 estimated tokens fails', async (t) => {
  const manyLines = `---\nname: example-skill\ndescription: ok.\n---\n\n` + 'line\n'.repeat(501);
  const root = await makeTree(t, { ...passingFiles(), 'skills/example-skill/SKILL.md': manyLines });
  assert.ok(validate(root).failures.some((f) => f.message.includes('lines')));

  const manyTokens = `---\nname: example-skill\ndescription: ok.\n---\n\n` + 'word '.repeat(5000);
  const root2 = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': manyTokens,
  });
  assert.ok(validate(root2).failures.some((f) => f.message.includes('tokens')));
});

test('forbidden file present fails', async (t) => {
  for (const forbidden of [
    'CLAUDE.md',
    'GEMINI.md',
    'MUSE.md',
    'scripts/sync-agent-config.mjs',
    '.github/copilot-instructions.md',
  ]) {
    const root = await makeTree(t, { ...passingFiles(), [forbidden]: '# forbidden\n' });
    const result = validate(root);
    assert.ok(
      result.failures.some((f) => f.check === 'forbidden' && f.file === forbidden),
      `expected forbidden failure for ${forbidden}`,
    );
  }
  const root = await makeTree(t, {
    ...passingFiles(),
    '.github/instructions/old.instructions.md': '# old\n',
  });
  assert.ok(validate(root).failures.some((f) => f.check === 'forbidden'));
  assert.equal(runCli(root).status, 1);
});

test('forbidden files inside ignored directories are not flagged', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    'node_modules/some-pkg/CLAUDE.md': '# vendored\n',
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
});

test('extractPathCandidates checks .agents/... once and keeps the dot-skip for rooted tails', async () => {
  const { extractPathCandidates } = await import('./validate-agent-files.mjs');
  // A root-relative .agents/... mention yields exactly one candidate:
  // the rooted-pattern tail (agents/...) is still skipped, so the
  // mention is not double-counted.
  assert.deepEqual(extractPathCandidates('See .agents/skills/example/SKILL.md for detail.'), [
    '.agents/skills/example/SKILL.md',
  ]);
  // The dot-skip survives for other rooted paths: .src/... is the tail
  // of a dotted path, not a root-relative src/... mention.
  assert.deepEqual(extractPathCandidates('See .src/does/not/exist.ts for detail.'), []);
  assert.deepEqual(extractPathCandidates('See foo.agents/skills/example/SKILL.md.'), []);
  assert.deepEqual(extractPathCandidates('See src/does/not/exist.ts for detail.'), [
    'src/does/not/exist.ts',
  ]);
});

test('extractPathCandidates resolves references/... against the skill root only', async () => {
  const { extractPathCandidates } = await import('./validate-agent-files.mjs');
  assert.deepEqual(
    extractPathCandidates('See references/missing.md for detail.', '.agents/skills/example'),
    ['.agents/skills/example/references/missing.md'],
  );
  // No skill root: a bare references/... mention is not scanned.
  assert.deepEqual(extractPathCandidates('See references/missing.md for detail.'), []);
  assert.deepEqual(extractPathCandidates('See references/missing.md for detail.', null), []);
  // A references/... suffix of a longer path is not a bare mention.
  assert.deepEqual(
    extractPathCandidates('See foo/references/missing.md for detail.', '.agents/skills/example'),
    [],
  );
  // A .agents/... mention already carries the full references/ path:
  // it yields one candidate, not a second skill-relative one.
  assert.deepEqual(
    extractPathCandidates(
      'See .agents/skills/example/references/missing.md for detail.',
      '.agents/skills/example',
    ),
    ['.agents/skills/example/references/missing.md'],
  );
});

test('plain prose about a missing skill reference remains a warning', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    '.agents/skills/example-skill/SKILL.md': skillBody(
      'example-skill',
      '\nSee references/does-not-exist.md and references/existing.md for detail.\n',
    ),
    '.agents/skills/example-skill/references/existing.md': '# Existing\n\nDetail.\n',
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].check, 'dead-reference');
  assert.ok(
    result.warnings[0].message.includes(
      '.agents/skills/example-skill/references/does-not-exist.md',
    ),
  );
  assert.equal(runCli(root).status, 0);
});

test('references/... in a reference file resolves against the skill root, not its own directory', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    '.agents/skills/example-skill/SKILL.md': skillBody('example-skill'),
    '.agents/skills/example-skill/references/other.md':
      '# Other\n\nSee references/missing.md and references/sibling.md.\n',
    '.agents/skills/example-skill/references/sibling.md': '# Sibling\n\nDetail.\n',
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.equal(result.warnings.length, 1);
  assert.ok(
    result.warnings[0].message.includes('.agents/skills/example-skill/references/missing.md'),
  );
  assert.equal(runCli(root).status, 0);
});

test('ambiguous .agents/... prose is a warning only; an existing path is not warned', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    'AGENTS.md':
      '# Root rules\n\nSee .agents/skills/example-skill/SKILL.md and .agents/skills/missing/SKILL.md.\n',
    '.agents/skills/example-skill/SKILL.md': skillBody('example-skill'),
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].check, 'dead-reference');
  assert.ok(result.warnings[0].message.includes('.agents/skills/missing/SKILL.md'));
  assert.equal(runCli(root).status, 0);
});

test('dead-reference warnings and duplicate headings together never change the exit code', async (t) => {
  const root = await makeTree(t, {
    'AGENTS.md':
      '# Shared heading\n\nSee src/does/not/exist.ts and .agents/skills/missing/SKILL.md.\n',
    'packages/game-engine/AGENTS.md': '# Shared heading\n\nEngine.\n',
    '.agents/skills/example-skill/SKILL.md': skillBody(
      'example-skill',
      '\nSee references/does-not-exist.md.\n',
    ),
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.ok(result.warnings.length >= 3);
  assert.ok(result.warnings.every((w) => w.check === 'dead-reference'));
  assert.equal(result.duplicateHeadings.length, 1);
  assert.equal(runCli(root).status, 0);
});

test('dead-path prose is a warning only and does not fail validation', async (t) => {
  const withDeadPath = skillBody('example-skill', '\nSee src/does/not/exist.ts for detail.\n');
  const root = await makeTree(t, {
    ...passingFiles(),
    'skills/example-skill/SKILL.md': withDeadPath,
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.equal(result.warnings.length, 1);
  assert.equal(result.warnings[0].check, 'dead-reference');
  assert.ok(result.warnings[0].message.includes('src/does/not/exist.ts'));
  assert.equal(runCli(root).status, 0);
});

test('maintained files reject explicit stale paths but resolve skill scripts and generated output', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    '.agents/skills/example/SKILL.md': skillBody(
      'example',
      [
        '`packages/web/src/test-utils/portedGames.ts`',
        '[missing](references/absent.md)',
        '```sh',
        'bash scripts/gone.sh',
        '```',
        '`packages/web/dist` and `packages/web/src/<id>/page.ts`',
        '`.agents/skills/example/scripts/check-e2e.sh`',
      ].join('\n'),
    ),
    '.agents/skills/example/references/usage.md':
      '`scripts/check-e2e.sh` and `node scripts/root.mjs`',
    '.agents/skills/example/scripts/check-e2e.sh': '',
    'scripts/root.mjs': '',
  });
  const { failures, warnings } = validate(root);
  assert.deepEqual(warnings, []);
  assert.deepEqual(
    failures.map((failure) => failure.message),
    [
      'mentioned path does not exist: packages/web/src/test-utils/portedGames.ts',
      'mentioned path does not exist: .agents/skills/example/references/absent.md',
      'mentioned path does not exist: scripts/gone.sh',
    ],
  );
  assert.equal(runCli(root).status, 1);
});

test('a document-relative link cannot borrow the skill script that satisfies a bare path', async (t) => {
  const skill = '.agents/skills/engineering-audit';
  const valid =
    '[local](scripts/check-ledger.mjs) and `scripts/check-ledger.mjs` and `scripts/root.mjs`';
  const root = await makeTree(t, {
    ...passingFiles(),
    [`${skill}/SKILL.md`]: skillBody('engineering-audit', `\n${valid}`),
    [`${skill}/scripts/check-ledger.mjs`]: '',
    'scripts/root.mjs': '',
  });
  assert.deepEqual(validate(root).failures, []);
  await writeFile(
    path.join(root, skill, 'SKILL.md'),
    skillBody('engineering-audit', `\n${valid} and [x](../../../scripts/check-ledger.mjs)`),
  );
  assert.deepEqual(
    validate(root).failures.map(({ message }) => message),
    ['mentioned path does not exist: scripts/check-ledger.mjs'],
  );
  assert.equal(runCli(root).status, 1);
});

test('checks literal root and filtered run commands against their own manifests', async (t) => {
  const root = await makeTree(t, {
    'package.json': JSON.stringify({ scripts: { test: 'vitest' } }),
    'packages/web/package.json': JSON.stringify({
      name: '@game-judge/web',
      scripts: { dev: 'vite' },
    }),
    'AGENTS.md': [
      '`corepack pnpm run test` and `pnpm --filter @game-judge/web run dev`',
      '`pnpm exec eslint` or `pnpm --filter <package> run test`',
      '```sh',
      'pnpm run dev && pnpm --filter @game-judge/web run test',
      '```',
    ].join('\n'),
  });
  assert.deepEqual(
    validate(root).failures.map((failure) => failure.message),
    ['unknown script: root dev', 'unknown script: @game-judge/web test'],
  );
});

test('archive and vendor references stay visible without affecting maintained warnings or exit', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    'docs/archive/old.md': '`scripts/old.sh`',
    '.agents/skills/modern-web-guidance/references/sample.md': '`src/example.ts`',
  });
  const { reports, warnings } = validate(root);
  assert.deepEqual(warnings, []);
  assert.equal(reports.archive.findings.length, 1);
  assert.equal(reports.vendor.findings.length, 1);
  assert.equal(runCli(root).status, 0);
});

test('duplicate top-level headings are reported, not failed', async (t) => {
  const root = await makeTree(t, {
    'AGENTS.md': '# Shared heading\n\nRoot.\n',
    'packages/game-engine/AGENTS.md': '# Shared heading\n\nEngine.\n',
    'skills/example-skill/SKILL.md': skillBody('example-skill'),
  });
  const result = validate(root);
  assert.deepEqual(result.failures, []);
  assert.equal(result.duplicateHeadings.length, 1);
  assert.equal(result.duplicateHeadings[0].heading, 'Shared heading');
  assert.deepEqual(result.duplicateHeadings[0].files, [
    'AGENTS.md',
    'packages/game-engine/AGENTS.md',
  ]);
  assert.equal(runCli(root).status, 0);
});

test('missing root AGENTS.md fails', async (t) => {
  const root = await makeTree(t, {
    'packages/game-engine/AGENTS.md': '# Engine rules\n\nShort.\n',
  });
  const result = validate(root);
  assert.ok(result.failures.some((f) => f.file === 'AGENTS.md' && f.message.includes('missing')));
});

test('provenance phrasing: decision records are found with their line numbers', () => {
  const text = [
    '# Rules',
    'Device scope (user ruling: phones first).',
    'The user chose the blue-grey background.',
    'Card style was settled on 2026-12-06.',
    '用户说：「最多适配折叠屏」。',
    'Keep the strip, as agreed in PR #586.',
    'The user has now explicitly approved the drawer.',
    'The user requested direct implementation.',
    '**Board follow-up — confirmed:** keep the paper edge.',
    'Seats stay square, per user request.',
    '用户定：卡片保持方形。',
    'See PR#12.',
    '用户：「卡片保持方形」。',
    'The user said: 「最多适配折叠屏」.',
    '用户说「不要横滑」。',
    '用户否决了扇形手牌。',
    '用户决定了保留纸板边。',
    '用户裁决了：先竞选。',
    '用户同意：按推荐。',
    '用户： “不要横滑”。',
    'Users chose the paper board.',
    'The users have chosen square seats.',
    "At the user's request, seats stay square.",
    "Seats stay square at the users' direction.",
    'Card style was settled on Dec 6, 2026.',
    'Card style was settled on December 6, 2026.',
    'Card style was settled on 6 December 2026.',
    'Card style was settled on Sept. 3rd 2025.',
    '用户选定了纸板方向。',
    '用户选择了方案 B。',
    '用户已经同意了。',
    '用户 说「不要横滑」。',
    '用户敲定方形座位。',
    '用户要求：不要横滑。',
    'The user has asked for square seats.',
    'Users have requested the paper board.',
    'Card style was settled on 6th December 2026.',
    'Card style was settled on 12/6/2026.',
    '卡片样式定于 2026年12月6日。',
    '用户 ：“保留方形”。',
    '用户已 定：方形。',
    "Seats stay square at the user's behest.",
    'As the user approved, seats are square.',
    'As the user ruled, seats are square.',
    'Seats are square per user ruling.',
    'Per the user requested layout, seats are square.',
  ].join('\n');
  assert.deepEqual(
    findProvenancePhrasing(text).map((hit) => [hit.line, hit.id]),
    [
      [2, 'user-ruling'],
      [3, 'user-decision'],
      [4, 'iso-date'],
      [5, 'user-remark-zh'],
      [6, 'pr-reference'],
      [7, 'user-decision'],
      [8, 'user-decision'],
      [9, 'status-label'],
      [10, 'per-user'],
      [11, 'user-remark-zh'],
      [12, 'pr-reference'],
      [13, 'user-remark-zh'],
      [14, 'user-decision'],
      [15, 'user-remark-zh'],
      [16, 'user-remark-zh'],
      [17, 'user-remark-zh'],
      [18, 'user-remark-zh'],
      [19, 'user-remark-zh'],
      [20, 'user-remark-zh'],
      [21, 'user-decision'],
      [22, 'user-decision'],
      [23, 'per-user'],
      [24, 'per-user'],
      [25, 'written-date'],
      [26, 'written-date'],
      [27, 'written-date'],
      [28, 'written-date'],
      [29, 'user-remark-zh'],
      [30, 'user-remark-zh'],
      [31, 'user-remark-zh'],
      [32, 'user-remark-zh'],
      [33, 'user-remark-zh'],
      [34, 'user-remark-zh'],
      [35, 'user-decision'],
      [36, 'user-decision'],
      [37, 'written-date'],
      [38, 'written-date'],
      [39, 'written-date'],
      [40, 'user-remark-zh'],
      [41, 'user-remark-zh'],
      [42, 'per-user'],
      [43, 'user-decision'],
      [44, 'user-decision'],
      [45, 'user-ruling'],
      [46, 'user-decision'],
    ],
  );
});

test('provenance phrasing: workflow instructions, UI copy, and code are allowed', () => {
  const text = [
    "Show the diff to the user and get the user's confirmation before committing.",
    'Once the user confirms the mock, move it to production.',
    "Ask the user to approve the release notes; wait for the user's decision.",
    'A rule the user has not decided does not go in.',
    'The bottom key reads 「查看身份」 and the menu row reads 「用户名」.',
    '- `compatibility_date` is `2026-10-01`.',
    '```',
    'user ruling 2026-12-06 PR #1',
    '```',
    '### 浮层',
    'When the user selects a seat, the seat lifts.',
    '自定义板子由用户定义，说明文字写在用户说明里。',
    '用户定制头像后立即生效；用户要求退款时弹出确认；用户说话时显示气泡。',
    '用户点「知道了」后卡片关闭。',
    '用户名：输入框；普通用户：只读；用户 ID: 数字；总用户: N。',
    'When the user requests a refund, users select a reason and the dialog closes.',
    'Release notes ship in May; December builds and the Dec 2026 tag carry no day.',
    'the version may 5 2026 build',
    '用户选择座位后高亮；用户希望看到的座位放在最前。',
    '````md',
    '```',
    'user ruling inside a four-backtick fence',
    '```ts',
    'user ruling after an info-string line, still inside the fence',
    '````',
  ].join('\n');
  assert.deepEqual(findProvenancePhrasing(text), []);
});

test('provenance phrasing fails validation with file:line; vendored skills are skipped', async (t) => {
  const root = await makeTree(t, {
    ...passingFiles(),
    'packages/web/AGENTS.md': '# Web rules\n\nPhones first (user ruling).\n',
    'docs/DESIGN.md': '# Design\n\nThe user approved the paper board.\n',
    '.agents/skills/modern-web-guidance/guides/a.md': 'Updated 2026-11-10.\n',
    'docs/other.md': 'The user chose this on 2026-12-06.\n',
  });
  const result = validate(root);
  const provenance = result.failures.filter((f) => f.check === 'provenance');
  assert.deepEqual(provenance.map((f) => `${f.file}:${f.line}`).sort(), [
    'docs/DESIGN.md:3',
    'packages/web/AGENTS.md:3',
  ]);
  const cli = runCli(root);
  assert.equal(cli.status, 1);
  assert.match(cli.stdout, /provenance: packages\/web\/AGENTS\.md:3: user-ruling/);
});

test('provenance phrasing keeps exact line numbers after a fenced block', () => {
  const text = ['# Rules', '```', 'code', '```', '', 'The user chose this.'].join('\n');
  assert.deepEqual(
    findProvenancePhrasing(text).map((hit) => [hit.line, hit.id]),
    [[6, 'user-decision']],
  );
});

test('provenance phrasing: a four-space indented backtick run does not open a fence', () => {
  const text = ['    ```', 'The user chose this.'].join('\n');
  assert.deepEqual(
    findProvenancePhrasing(text).map((hit) => [hit.line, hit.id]),
    [[2, 'user-decision']],
  );
});

test('provenance phrasing: per-user hands off only what user-decision and user-ruling report', () => {
  const ids = (text) => findProvenancePhrasing(text).map((hit) => hit.id);
  const cases = [
    ['Seats are square per user ruling.', ['user-ruling']],
    ['Seats are square per user rulings.', ['user-ruling']],
    ['Device scope follows user rulings.', ['user-ruling']],
    ['Per the user requested layout.', ['user-decision']],
    ['per user has approved the layout', ['user-decision']],
    ['per users chose', ['user-decision']],
    ['Seats are square per users ruling.', ['per-user']],
    ['Per the users ruling, seats are square.', ['per-user']],
    ['per user  ruling', ['per-user']],
    ['per user\tsaid', ['per-user']],
    ['per user\u3000said', ['per-user']],
    ['per users  approved', ['per-user']],
    ['per the user chosen layout', ['per-user']],
    ["per the user's request", ['per-user']],
  ];
  for (const [text, expected] of cases) {
    assert.deepEqual(ids(text), expected, text);
  }
});

test('provenance phrasing: every English decision verb matches in both tenses', async () => {
  const { EN_DECISION_VERBS } = await import('./validate-agent-files.mjs');
  const hasDecision = (text) =>
    findProvenancePhrasing(text).some((hit) => hit.id === 'user-decision');
  for (const verb of EN_DECISION_VERBS) {
    const [past, participle] = Array.isArray(verb) ? verb : [verb, verb];
    for (const text of [
      `The user ${past} square seats.`,
      `Users ${past} square seats.`,
      `The user has ${participle} square seats.`,
      `Users have ${participle} square seats.`,
      `The user had ${participle} square seats.`,
    ]) {
      assert.ok(hasDecision(text), text);
    }
  }
});

test('provenance phrasing: every Chinese remark verb matches with each anchor', async () => {
  const { ZH_REMARK_VERBS, ZH_RULING_VERBS } = await import('./validate-agent-files.mjs');
  const hasRemark = (text) =>
    findProvenancePhrasing(text).some((hit) => hit.id === 'user-remark-zh');
  for (const prefix of ['', '已', '已经', ' ', ' 已经', '\t', '\u3000', '已 ']) {
    for (const verb of ZH_REMARK_VERBS) {
      for (const anchor of ['：', ':', ' 「', '“', '了']) {
        const text = `用户${prefix}${verb}${anchor}保留方形。`;
        assert.ok(hasRemark(text), text);
      }
    }
    for (const verb of ZH_RULING_VERBS) {
      const text = `用户${prefix}${verb}。`;
      assert.ok(hasRemark(text), text);
    }
  }
});
