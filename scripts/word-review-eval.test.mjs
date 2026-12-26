import { expect, it } from 'vitest';

import { parseArguments } from './word-review-eval.mjs';

it('validates review options before reading samples or starting a server', () => {
  for (const args of [
    ['--data'],
    ['--data', ''],
    ['--data=package.json'],
    ['--unknown'],
    ['--batch', '0', '--batch', '2'],
    ['--repeat=1e2'],
    ['--thinking=bad'],
    ['--run', '--run'],
  ]) {
    expect(() => parseArguments(['fibking', ...args]), args.join(' ')).toThrow(/--/);
  }
  expect(parseArguments(['fibking', '--data=.', '--delay=0', '--batch', '2'])).toMatchObject({
    run: false,
    delaySeconds: 0,
    batch: 2,
    dataDir: process.cwd(),
  });
});

it('rejects a four-second interval for real reviews', () => {
  expect(() => parseArguments(['fibking', '--run', '--delay=4'])).toThrow(
    '真实审核请求间隔至少 5 秒',
  );
});

it('accepts the five-second minimum for real reviews without starting a review', () => {
  expect(parseArguments(['fibking', '--run', '--delay=5'])).toMatchObject({
    run: true,
    delaySeconds: 5,
  });
});
