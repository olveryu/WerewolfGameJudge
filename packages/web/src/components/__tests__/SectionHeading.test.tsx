/**
 * The shared group heading (hierarchy plan A8): its level picks the element, an aside sits beside
 * the heading outside its name, and the sheet draws no decoration.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { SectionHeading } from '../SectionHeading';

const sheet = readFileSync(join(import.meta.dirname, '../SectionHeading.css'), 'utf8');

describe('SectionHeading', () => {
  it.each([2, 3, 4] as const)('renders level %i as that heading', (level) => {
    render(<SectionHeading level={level}>经典板子</SectionHeading>);
    expect(screen.getByRole('heading', { level, name: '经典板子' })).toBeInTheDocument();
  });

  it('keeps the aside out of the heading name', () => {
    render(
      <SectionHeading level={2} aside="3 个玩法">
        你画我猜
      </SectionHeading>,
    );
    expect(screen.getByRole('heading', { level: 2, name: '你画我猜' })).toBeInTheDocument();
    expect(screen.getByText('3 个玩法')).not.toBe(screen.getByRole('heading'));
  });

  it('draws the second tier with no decoration', () => {
    expect(sheet).toMatch(
      /\.section-heading\s*\{[^}]*font-size:\s*var\(--font-secondary\);[^}]*font-weight:\s*var\(--weight-semibold\);/,
    );
    // A sub-group heading (level 4) is one step down, at caption size.
    expect(sheet).toMatch(
      /\.section-heading\[data-level='4'\]\s*\{[^}]*font-size:\s*var\(--font-caption\);/,
    );
    expect(sheet).not.toMatch(/::(before|after)/);
    expect(sheet).not.toMatch(/background/);
  });
});
