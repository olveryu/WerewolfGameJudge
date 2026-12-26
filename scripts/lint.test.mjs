import { ESLint, Linter } from 'eslint';
import { expect, it } from 'vitest';

const eslint = new ESLint();

it('lints real Node script paths with Node globals and no implicit names', async () => {
  const [result] = await eslint.lintText('process.stdout.write(Buffer.from(missingName));', {
    filePath: 'scripts/lint.mjs',
  });
  expect(result.messages.map((message) => message.ruleId)).toEqual(['no-undef']);
  expect(result.messages[0].message).toContain('missingName');
});

it('forbids direct and destructured randomness without overriding Web property rules', async () => {
  const linter = new Linter();
  for (const file of [
    'packages/game-engine/src/platform/random/shuffle.ts',
    'packages/api-worker/src/index.ts',
    'packages/web/src/App.tsx',
    'packages/web/src/theme/windowClass.ts',
    'packages/web/src/utils/corsImage.ts',
    'packages/web/src/features/gacha/pack/PackReveal.tsx',
    'packages/web/src/example.stories.tsx',
    'packages/game-engine/src/__tests__/shuffle.ts',
    'packages/api-worker/src/example.test.ts',
  ]) {
    const { rules } = await eslint.calculateConfigForFile(file);
    const rule = rules['no-restricted-properties'];
    const check = (code) =>
      linter.verify(code, { rules: { 'no-restricted-properties': rule ?? 'off' } });
    const allowed = /\/pack\/|stories\.tsx|__tests__|\.test\.ts/.test(file);
    expect(check('choose(Math.random);'), file).toHaveLength(allowed ? 0 : 1);
    expect(
      check(`Math . random(); Math['random'](); const { random: pick } = Math;`),
      file,
    ).toHaveLength(allowed ? 0 : 3);
    expect(check(`'Math.random()'; // Math.random()`)).toEqual([]);
    if (file.endsWith('App.tsx')) expect(check('window.Image; window.innerWidth;')).toHaveLength(2);
  }
});
