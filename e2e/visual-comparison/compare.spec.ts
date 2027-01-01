import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { PNG } from 'pngjs';

import { expect, test } from '../fixtures/app.fixture';
import { VISUAL_COMPARISON_TIMEOUT_MS } from '../helpers/budgets';

/** Classify the extent of a failed comparison for review, never to decide whether it passes. */
function changeRegion(before: Buffer, after: Buffer): string {
  const a = PNG.sync.read(before);
  const b = PNG.sync.read(after);
  const { width, height } = a;
  if (width !== b.width || height !== b.height) return 'Dimensions changed';
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    const start = y * width * 4;
    const end = start + width * 4;
    if (!a.data.subarray(start, end).equals(b.data.subarray(start, end))) {
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (bottom < top) throw new Error('A failed image comparison has identical decoded pixels');
  if (bottom < height / 6) return 'Top band only';
  if (top >= (height * 5) / 6) return 'Bottom band only';
  return 'Other changes';
}

test('every rendered PNG matches its reviewed baseline', () => {
  const info = test.info();
  test.setTimeout(VISUAL_COMPARISON_TIMEOUT_MS);
  const candidates = path.resolve(process.env.VISUAL_CANDIDATES ?? 'baselines');
  const names = readdirSync(candidates).sort();
  expect(names.length).toBeGreaterThan(0);
  const committed = readdirSync(path.join(__dirname, '../visual/__screenshots__'));
  if (process.env.VISUAL_SCOPE === 'targeted') {
    expect(names).toEqual(JSON.parse(readFileSync('visual-subset.json', 'utf8')));
  } else {
    expect(
      committed.filter((name) => name.endsWith('.png') && !names.includes(name)),
      'missing candidates',
    ).toEqual([]);
  }
  const groups = new Map<string, string[]>();
  const results = [];
  for (const name of names) {
    expect(name).toMatch(/^[a-zA-Z0-9_-]+\.png$/);
    const actual = readFileSync(path.join(candidates, name));
    const previous = info.errors.length;
    if (info.project.name === 'candidate-review') {
      // A review collects pixel differences, not infrastructure errors. The PR project below
      // always records every mismatch as a failing assertion.
      const expected = info.snapshotPath(name);
      PNG.sync.read(actual);
      if (existsSync(expected)) {
        try {
          expect(actual).toMatchSnapshot(name);
          results.push({ name, outcome: 'match', region: null });
          continue;
        } catch (error) {
          if (!(error instanceof Error) || !('matcherResult' in error)) throw error;
          const result = error.matcherResult;
          if (
            !result ||
            typeof result !== 'object' ||
            !('name' in result) ||
            result.name !== 'toMatchSnapshot' ||
            !existsSync(info.outputPath(name.replace(/\.png$/, '-diff.png')))
          )
            throw error;
        }
      }
    } else {
      // Soft assertions collect *all* diffs without restarting a worker after each changed image.
      expect.soft(actual).toMatchSnapshot(name);
    }
    if (info.project.name !== 'candidate-review' && info.errors.length === previous) {
      results.push({ name, outcome: 'match', region: null });
      continue;
    }
    const expected = info.snapshotPath(name);
    const region = existsSync(expected) ? changeRegion(readFileSync(expected), actual) : 'New';
    results.push({ name, outcome: region === 'New' ? 'new' : 'difference', region });
    const group = groups.get(region) ?? [];
    group.push(name);
    groups.set(region, group);
  }
  const summary = [
    `## Visual review · ${names.length} candidates`,
    ...Array.from(
      groups,
      ([region, files]) =>
        `<details><summary>${region} (${files.length})</summary>\n\n${files.map((name) => `- \`${name}\``).join('\n')}\n\n</details>`,
    ),
  ].join('\n\n');
  writeFileSync(info.outputPath('review.md'), summary);
  writeFileSync(info.outputPath('comparison.json'), JSON.stringify(results));
});
