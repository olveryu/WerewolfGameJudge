/**
 * Chip tones read at AA in both states: the ink is the text on the white chip and on the tone's
 * own tint when pressed (UI drift lock P8 QA F1/F2; hierarchy plan A1, X1). The tone → ink and
 * tone → tint tables are read from Chip.css, so a tone pointing at a hue below 4.5:1 fails here.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';

import { contrast, flatten } from '@/test-utils/contrast';
import { colors } from '@/theme/colors';
import { withAlpha } from '@/theme/colorUtils';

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

function blockOf(selector: string): string {
  // Escape every regex metacharacter (including backslash) so any selector reads literally.
  const literal = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const block = new RegExp(`${literal}\\s*\\{([^}]*)\\}`).exec(sheet)?.[1];
  if (block === undefined) throw new Error(`No rule for ${selector}`);
  return block;
}

function inkOf(selector: string): string {
  const ink = /--chip-ink:\s*var\((--color-[\w-]+)\)/.exec(blockOf(selector));
  if (ink?.[1] === undefined) throw new Error(`No --chip-ink in ${selector}`);
  return paletteColor(ink[1]);
}

/** `--color-wolf-a12` → the wolf hue at 12%, as the `rgb(… / a%)` the palette publishes. */
function tintOf(selector: string): string {
  const tint = /--chip-tint:\s*var\(--color-([\w-]+)-a(\d+)\)/.exec(blockOf(selector));
  if (tint?.[1] === undefined || tint[2] === undefined) {
    throw new Error(`No --chip-tint in ${selector}`);
  }
  return withAlpha(paletteColor(`--color-${tint[1]}`), Number(tint[2]) / 100);
}

const TONES: readonly ChipTone[] = ['wolf', 'god', 'villager', 'third', 'neutral', 'success'];
/** Tones a filter / toggle chip is drawn in when pressed: each declares its own tint. */
const TOGGLE_TONES: readonly ChipTone[] = ['neutral', 'success'];

describe('Chip tone contrast', () => {
  it('styles every tone, and paints a pressed chip as its tint with the ink, never a fill', () => {
    const styled = [...sheet.matchAll(/\.chip\[data-tone='([\w-]+)'\]\s*\{/g)].map((m) => m[1]);
    expect(styled.toSorted()).toEqual([...TONES].toSorted());
    expect(sheet).toMatch(/\.chip\[data-tone\]\s*\{[^}]*color:\s*var\(--chip-ink\);/);
    const pressed = blockOf(".chip[aria-pressed='true']");
    expect(pressed).toMatch(/background:\s*var\(--chip-tint\);/);
    expect(pressed).toMatch(/color:\s*var\(--chip-ink\);/);
    expect(sheet).not.toContain('--color-text-inverse');
  });

  const selectorOf = (tone: ChipTone): string => `.chip[data-tone='${tone}']`;

  it.each([['primary (default)', '.chip'], ...TONES.map((tone) => [tone, selectorOf(tone)])])(
    '%s reads at 4.5:1 unpressed',
    (_, selector) => {
      expect(contrast(inkOf(selector), colors.surface)).toBeGreaterThanOrEqual(4.5);
    },
  );

  // Faction chips are action chips in the product (AI 攻略 on the role intro card), never pressed; they
  // carry no tint and leave with the intro card's move onto the reveal dwell page.
  it.each([
    ['primary (default)', '.chip'],
    ...TOGGLE_TONES.map((tone) => [tone, selectorOf(tone)]),
  ])('%s reads at 4.5:1 pressed, on its own tint', (_, selector) => {
    for (const surface of [colors.background, colors.surface]) {
      expect(contrast(inkOf(selector), flatten(tintOf(selector), surface))).toBeGreaterThanOrEqual(
        4.5,
      );
    }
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
