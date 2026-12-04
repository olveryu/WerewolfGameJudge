/**
 * A disabled key keeps its own fill and shape, dimmed as a whole (hierarchy plan A6, M3): the
 * look lives once in Button.css, for `:disabled` and for `aria-disabled` (a key that still
 * explains why it is unavailable), and for the icon key.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { Button } from '../Button';

const sheet = readFileSync(join(import.meta.dirname, '../Button.css'), 'utf8');
/** The sheet without comments, so a rule's selector list starts at its first selector. */
const uncommented = sheet.replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule whose selector list names `selector`, as `[selectorList, body]`. */
function rulesNaming(selector: string): readonly (readonly [string, string])[] {
  return [...uncommented.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .map((match) => [match[1]?.trim() ?? '', match[2] ?? ''] as const)
    .filter(([selectors]) => selectors.split(',').some((part) => part.trim() === selector));
}

describe('Button disabled look', () => {
  it.each(['.button:disabled', ".button[aria-disabled='true']", '.icon-button:disabled'])(
    '%s is dimmed in place, never a dashed placeholder',
    (selector) => {
      const rules = rulesNaming(selector);
      expect(rules.length).toBeGreaterThan(0);
      const bodies = rules.map(([, body]) => body).join('\n');
      expect(bodies).toMatch(/opacity:\s*var\(--opacity-disabled\);/);
      expect(bodies).not.toMatch(/dashed/);
      expect(bodies).not.toMatch(/background(-color)?:\s*var\(--color-background\)/);
    },
  );

  it('keeps the faction tone fill on a disabled key', () => {
    expect(sheet).toMatch(/\.button\[data-tone\]\s*\{[^}]*background:\s*var\(--button-tone\);/);
  });

  it('keeps an aria-disabled key pressable so it can say why', () => {
    const onClick = vi.fn();
    render(
      <Button aria-disabled onClick={onClick}>
        加入
      </Button>,
    );
    const key = screen.getByRole('button', { name: '加入' });
    expect(key).toHaveAttribute('aria-disabled', 'true');
    expect(key).toBeEnabled();
    key.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
