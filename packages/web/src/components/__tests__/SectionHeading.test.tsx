/**
 * The shared group heading (hierarchy plan A8): where it is placed picks the element, its tier the
 * look, and the sheet draws no decoration.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { render, screen } from '@testing-library/react';

import {
  HeadingsUnderTitle,
  HeadingsUnderUntitledSurface,
  NestedHeadings,
  PlacedHeading,
  SectionHeading,
} from '../SectionHeading';

const sheet = readFileSync(join(import.meta.dirname, '../SectionHeading.css'), 'utf8');

describe('SectionHeading', () => {
  it('opens at h2 under a page title or in a sheet with no visible title', () => {
    render(<SectionHeading tier="group">经典板子</SectionHeading>);
    expect(screen.getByRole('heading', { level: 2, name: '经典板子' })).toBeInTheDocument();
  });

  it('opens at h3 under a surface’s own h2 title, and one further under each group', () => {
    render(
      <HeadingsUnderTitle>
        <SectionHeading tier="group">战绩</SectionHeading>
        <NestedHeadings>
          <SectionHeading tier="subgroup">胜负</SectionHeading>
          <PlacedHeading className="record-title">投票明细</PlacedHeading>
        </NestedHeadings>
      </HeadingsUnderTitle>,
    );
    expect(screen.getByRole('heading', { level: 3, name: '战绩' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: '胜负' })).toHaveAttribute(
      'data-tier',
      'subgroup',
    );
    expect(screen.getByRole('heading', { level: 4, name: '投票明细' })).toHaveClass('record-title');
  });

  it('restarts at h2 on a surface with no visible title, wherever it was opened from', () => {
    render(
      <HeadingsUnderTitle>
        <NestedHeadings>
          <HeadingsUnderUntitledSurface>
            <SectionHeading tier="group">对局</SectionHeading>
          </HeadingsUnderUntitledSurface>
        </NestedHeadings>
      </HeadingsUnderTitle>,
    );
    expect(screen.getByRole('heading', { level: 2, name: '对局' })).toBeInTheDocument();
  });

  it('styles a placed heading by its class, never by an element its placement may change', () => {
    const src = join(import.meta.dirname, '../..');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
      (file) => file.endsWith('.tsx') && !file.includes('__tests__'),
    );
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(join(src, file), 'utf8');
      if (!source.includes('<PlacedHeading')) continue;
      for (const [statement, css] of source.matchAll(/^import '\.\/([\w.-]+\.css)';$/gm)) {
        if (css === undefined) throw new Error(`unparsed stylesheet import: ${statement}`);
        const sheetPath = join(src, dirname(file), css);
        if (/(^|[\s>+~,(])h[1-6]\b[^{;]*\{/m.test(readFileSync(sheetPath, 'utf8'))) {
          offenders.push(sheetPath);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('fails fast past h4 instead of skipping or repeating a level', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() =>
      render(
        <HeadingsUnderTitle>
          <NestedHeadings>
            <NestedHeadings>
              <SectionHeading tier="subgroup">过深</SectionHeading>
            </NestedHeadings>
          </NestedHeadings>
        </HeadingsUnderTitle>,
      ),
    ).toThrow('NestedHeadings under an h4');
  });

  it('draws the second tier with no decoration', () => {
    expect(sheet).toMatch(
      /\.section-heading\s*\{[^}]*font-size:\s*var\(--font-secondary\);[^}]*font-weight:\s*var\(--weight-semibold\);/,
    );
    // A sub-group heading is one step down, at caption size.
    expect(sheet).toMatch(
      /\.section-heading\[data-tier='subgroup'\]\s*\{[^}]*font-size:\s*var\(--font-caption\);/,
    );
    expect(sheet).not.toMatch(/::(before|after)/);
    expect(sheet).not.toMatch(/background/);
  });
});
