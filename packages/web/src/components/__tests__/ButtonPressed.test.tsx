/**
 * The pressed toggle key (upvote) is a `secondary` Button with `aria-pressed`: the look lives once
 * in Button.css, and its ink reads at AA on the tinted fill over a card.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { contrast, flatten } from '@/test-utils/contrast';
import { colors } from '@/theme/colors';

import { Button } from '../Button';

const sheet = readFileSync(join(import.meta.dirname, '../Button.css'), 'utf8');

/** `#285F86` at 15% → `rgb(40 95 134 / 15%)`, the shape `flatten` reads. */
function tint(hex: string, percent: number): string {
  const [red, green, blue] = [1, 3, 5].map((offset) =>
    Number.parseInt(hex.slice(offset, offset + 2), 16),
  );
  return `rgb(${red} ${green} ${blue} / ${percent}%)`;
}

describe('Button pressed toggle', () => {
  it('announces the state as aria-pressed', () => {
    render(
      <>
        <Button variant="secondary" pressed onClick={() => undefined}>
          点赞
        </Button>
        <Button variant="secondary" pressed={false} onClick={() => undefined}>
          已取消
        </Button>
        <Button variant="secondary" onClick={() => undefined}>
          采纳
        </Button>
      </>,
    );
    expect(screen.getByRole('button', { name: '点赞' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '已取消' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '采纳' })).not.toHaveAttribute('aria-pressed');
  });

  it('paints the pressed look once, on the secondary key', () => {
    expect(sheet).toMatch(
      /\.button\[data-variant='secondary'\]\[aria-pressed='true'\][^{]*\{[^}]*border-color:\s*var\(--color-primary\);[^}]*background-color:\s*var\(--color-primary-a15\);[^}]*color:\s*var\(--color-primary-dark\);/,
    );
    expect(sheet.match(/aria-pressed='true'/g)).toHaveLength(1);
  });

  it('reads at 4.5:1 on the tinted fill and keeps a 3:1 edge on a card', () => {
    const fill = flatten(tint(colors.primary, 15), colors.card);
    expect(contrast(colors.primaryDark, fill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.primary, colors.card)).toBeGreaterThanOrEqual(3);
  });
});
