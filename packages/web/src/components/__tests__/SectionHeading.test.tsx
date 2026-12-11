/**
 * The shared group heading (hierarchy plan A8): its level picks the element, its tier the look,
 * and the sheet draws no decoration.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { SectionHeading } from '../SectionHeading';

const sheet = readFileSync(join(import.meta.dirname, '../SectionHeading.css'), 'utf8');

describe('SectionHeading', () => {
  it.each([2, 3, 4] as const)('renders level %i as that heading', (level) => {
    render(
      <SectionHeading level={level} tier="group">
        经典板子
      </SectionHeading>,
    );
    expect(screen.getByRole('heading', { level, name: '经典板子' })).toBeInTheDocument();
  });

  it('draws the tier whatever the level', () => {
    render(
      <SectionHeading level={3} tier="subgroup">
        身份
      </SectionHeading>,
    );
    expect(screen.getByRole('heading', { level: 3, name: '身份' })).toHaveAttribute(
      'data-tier',
      'subgroup',
    );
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
