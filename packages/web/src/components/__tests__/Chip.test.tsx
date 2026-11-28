/**
 * Chip tones read at AA in both states: the ink is the text on the white chip and the fill behind
 * white text when pressed (UI drift lock P8 QA F1/F2). The tone → ink table is read from Chip.css,
 * so a tone that points its ink at a hue below 4.5:1 fails here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { contrast } from '@/test-utils/contrast';
import { colors } from '@/theme/colors';

import { Chip, type ChipTone } from '../Chip';

const sheet = readFileSync(join(import.meta.dirname, '../Chip.css'), 'utf8');

/** `--color-villager-text` → `villagerText`. */
function paletteColor(customProperty: string): string {
  const key = customProperty
    .replace(/^--color-/, '')
    .replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  const value: unknown = Object.entries(colors).find(([name]) => name === key)?.[1];
  if (typeof value !== 'string' || !value.startsWith('#')) {
    throw new Error(`No opaque palette colour for ${customProperty}`);
  }
  return value;
}

function inkOf(selector: string): string {
  // Escape every regex metacharacter (including backslash) so any selector reads literally.
  const literal = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = new RegExp(`${literal}\\s*\\{([^}]*)\\}`).exec(sheet);
  const ink = /--chip-ink:\s*var\((--color-[\w-]+)\)/.exec(block?.[1] ?? '');
  if (ink?.[1] === undefined) throw new Error(`No --chip-ink in ${selector}`);
  return paletteColor(ink[1]);
}

const TONES: readonly ChipTone[] = ['wolf', 'god', 'villager', 'third', 'neutral', 'success'];

describe('Chip tone contrast', () => {
  it('styles every tone, and paints text and the pressed fill with the ink', () => {
    const styled = [...sheet.matchAll(/\.chip\[data-tone='([\w-]+)'\]\s*\{/g)].map((m) => m[1]);
    expect(styled.toSorted()).toEqual([...TONES].toSorted());
    expect(sheet).toMatch(/\.chip\[data-tone\]\s*\{[^}]*color:\s*var\(--chip-ink\);/);
    expect(sheet).toMatch(
      /\.chip\[aria-pressed='true'\]\s*\{[^}]*background:\s*var\(--chip-ink\);[^}]*color:\s*var\(--color-text-inverse\);/,
    );
  });

  const cases: readonly (readonly [string, string])[] = [
    ['primary (default)', '.chip'],
    ...TONES.map((tone): readonly [string, string] => [tone, `.chip[data-tone='${tone}']`]),
  ];
  it.each(cases)('%s reads at 4.5:1 unpressed and pressed', (_, selector) => {
    const ink = inkOf(selector);
    expect(contrast(ink, colors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors.textInverse, ink)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps the touch-target height', () => {
    expect(sheet).toMatch(/\.chip\s*\{[^}]*min-height:\s*var\(--size-min-touch-target\);/);
  });

  it('announces a filter chip as a toggle and an action chip as a plain button', () => {
    render(
      <>
        <Chip pressed tone="villager" onClick={() => undefined}>
          平民
        </Chip>
        <Chip onClick={() => undefined}>AI 解读</Chip>
      </>,
    );
    expect(screen.getByRole('button', { name: '平民' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'AI 解读' })).not.toHaveAttribute('aria-pressed');
  });
});
