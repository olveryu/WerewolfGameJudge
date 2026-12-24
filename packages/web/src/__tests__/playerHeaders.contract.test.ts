import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

import { cssFiles } from './support/pressTable';

const root = join(import.meta.dirname, '..');
const surfaces = [
  'routes/home/HomePage.tsx',
  'components/ScreenHeader.tsx',
  'features/room/components/RoomShell.tsx',
];

describe('player header ownership', () => {
  it.each(surfaces)('%s takes its paper and rule from the shared surface', (file) => {
    const source = readFileSync(join(root, file), 'utf8');
    expect(source).toMatch(/<header\s[^>]*className="[^"]*\bpage-header-surface\b/);
    expect(source).toContain('HeaderSurface.css');
  });

  it('keeps local dividers off page headers, panel titles and their tab rows', () => {
    const violations: string[] = [];
    for (const file of cssFiles(root)) {
      if (file.endsWith('/HeaderSurface.css')) continue;
      postcss.parse(readFileSync(file, 'utf8')).walkRules((rule) => {
        if (
          !rule.selectors.some((selector) =>
            /\.(?:home-top-bar|screen-header|room-header|bottom-sheet-header|panel-subpage-header|panel-dialog-tabs|assistant-header)(?=[:[]|$)[^\s>+~]*$/.test(
              selector,
            ),
          )
        )
          return;
        rule.walkDecls(/^border(?:-(?:bottom|block|block-end))?$/, (decl) => {
          violations.push(`${file}:${decl.source?.start?.line} ${decl.prop}`);
        });
      });
    }
    expect(violations).toEqual([]);
  });
});
