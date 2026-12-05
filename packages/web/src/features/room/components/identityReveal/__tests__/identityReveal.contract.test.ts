/**
 * Contract: the identity reveal is one timeline, one palette and CSS motion alone (plan §6, §9.1).
 *
 * - No sound: nothing in the reveal imports audio.
 * - No script clock: no timers or WAAPI; the key unlocks on its own keyframe's `animationend`.
 * - Every time in the sheets is a token: the reveal timeline or the shared motion scale.
 * - No faction drives a colour or an attribute (anti-peek: every role looks the same until read).
 * - A screen narrower than the design scales the whole stage, never relays it out.
 * - The card is dealt from the deck: the deck's place and the deal's start are one pair, on the
 *   card's own row, never a screen size.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..');

function sources(extension: string): { readonly file: string; readonly text: string }[] {
  return readdirSync(DIR)
    .filter((entry) => entry.endsWith(extension))
    .map((file) => ({ file, text: readFileSync(join(DIR, file), 'utf-8') }));
}

const scripts = sources('.tsx');
const sheets = sources('.css');

describe('identity reveal contract', () => {
  it('covers every component and both sheets', () => {
    expect(scripts.map((source) => source.file).sort()).toEqual([
      'IdentityRevealDialog.tsx',
      'IdentitySkillBox.tsx',
      'RoleViewingReveal.tsx',
    ]);
    expect(sheets.map((source) => source.file).sort()).toEqual([
      'IdentityRevealDialog.css',
      'IdentitySkillBox.css',
    ]);
  });

  it.each(scripts)('$file imports no audio and runs no script clock', ({ text }) => {
    expect(text).not.toMatch(/from\s+['"][^'"]*(audio|sound|howler|pixi)[^'"]*['"]/i);
    expect(text).not.toMatch(/\bnew Audio\b/);
    expect(text).not.toMatch(/\b(setTimeout|setInterval|requestAnimationFrame)\b/);
    expect(text).not.toMatch(/\.animate\(/);
  });

  it.each(scripts)('$file reads no faction and no missing portrait', ({ text }) => {
    expect(text).not.toMatch(/\.alignment\b/);
    expect(text).not.toMatch(/data-(alignment|faction|tone)\b/);
    expect(text).not.toMatch(/portrait\s*===\s*null/);
  });

  it.each(sheets)('$file colours nothing by faction', ({ text }) => {
    expect(text).not.toMatch(/--faction-/);
    expect(text).not.toMatch(/--color-(wolf|god|villager|third)\b/);
    expect(text).not.toMatch(/data-(alignment|faction|tone)\b/);
  });

  it.each(sheets)('$file times every animation with a token', ({ text }) => {
    const declarations = text.match(/\banimation(-delay|-duration)?\s*:[^;]+;/g) ?? [];
    expect(declarations.length).toBeGreaterThan(0);
    for (const declaration of declarations) {
      expect(declaration).not.toMatch(/\d(ms|s)\b/);
      for (const token of declaration.match(/var\(--[a-z-]+\)/g) ?? []) {
        expect(token).toMatch(/^var\(--(identity-reveal-[a-z-]+|duration-(fast|base|slow))\)$/);
      }
    }
  });

  describe('the deal leaves the deck', () => {
    const sheet = readFileSync(join(DIR, 'IdentityRevealDialog.css'), 'utf-8');
    const tokens = readFileSync(join(DIR, '../../../../theme/tokens.css'), 'utf-8');
    const PAIR = 'var(--size-identity-reveal-deal-from-x) var(--size-identity-reveal-deal-drop)';

    /** The declarations of the first block opened by exactly this prelude. */
    function block(prelude: string): string {
      const start = sheet.indexOf(`\n${prelude} {`);
      expect(start, prelude).toBeGreaterThanOrEqual(0);
      const open = sheet.indexOf('{', start);
      let depth = 0;
      for (let index = open; index < sheet.length; index += 1) {
        if (sheet[index] === '{') depth += 1;
        if (sheet[index] === '}') depth -= 1;
        if (depth === 0) return sheet.slice(open + 1, index);
      }
      throw new Error(`unclosed block ${prelude}`);
    }

    function declaration(body: string, property: string): string {
      const match = new RegExp(`(?:^|[;{\\s])${property}\\s*:([^;]+);`).exec(body);
      expect(match, property).not.toBeNull();
      return (match?.[1] ?? '').replace(/\s+/g, ' ').trim();
    }

    it('defines the pair once, as tokens, across to the middle of the card row', () => {
      expect(tokens.match(/--size-identity-reveal-deal-from-x\s*:/g)).toHaveLength(1);
      expect(tokens.match(/--size-identity-reveal-deal-drop\s*:/g)).toHaveLength(1);
      expect(tokens).toMatch(/--size-identity-reveal-deal-from-x\s*:[^;]*\b50cqi\b[^;]*;/);
      expect(sheet).not.toMatch(/--size-identity-reveal-deal-(from-x|drop)\s*:/);
      expect(declaration(block('.identity-reveal-top'), 'container-type')).toBe('inline-size');
    });

    it('moves the deck and starts the deal by the same pair', () => {
      expect(declaration(block('.identity-reveal-deck'), 'translate')).toBe(PAIR);
      const from = block('@keyframes identity-reveal-deal')
        .replace(/\s+/g, ' ')
        .replace(/\( /g, '(')
        .replace(/ \)/g, ')');
      expect(from).toContain(
        'transform: translate(var(--size-identity-reveal-deal-from-x), var(--size-identity-reveal-deal-drop))',
      );
    });

    it('centres the deck on the card box before the pair moves it', () => {
      const card = block('.identity-reveal-card');
      const deck = block('.identity-reveal-deck');
      expect(declaration(card, 'inset-block-start')).toBe('0');
      expect(declaration(card, 'inset-inline-end')).toBe('var(--space-medium)');
      expect(declaration(deck, 'inset-block-start')).toBe(
        'calc( (var(--size-identity-reveal-card-height) - var(--size-identity-reveal-deck-height)) / 2 )',
      );
      expect(declaration(deck, 'inset-inline-end')).toBe(
        'calc( var(--space-medium) + (var(--size-identity-reveal-card-width) - var(--size-identity-reveal-deck-width)) / 2 )',
      );
    });

    it('lays the stage out at the design width and scales it down to a narrower reveal', () => {
      expect(declaration(block('.identity-reveal'), 'container-type')).toBe('inline-size');
      const stage = block('.identity-reveal-stage');
      expect(declaration(stage, 'inline-size')).toBe('var(--size-identity-reveal-stage-width)');
      expect(declaration(stage, 'scale')).toBe(
        'min(1, 100cqi / var(--size-identity-reveal-stage-width))',
      );
      expect(declaration(stage, 'inset-inline-start')).toBe(
        'calc(50% - var(--size-identity-reveal-stage-width) / 2)',
      );
    });

    it('reads no screen size for the deal', () => {
      expect(sheet).not.toMatch(/deal[^}]*--size-identity-reveal-stage-width/);
      expect(block('@keyframes identity-reveal-deal')).not.toMatch(/\d+px/);
    });
  });
});
