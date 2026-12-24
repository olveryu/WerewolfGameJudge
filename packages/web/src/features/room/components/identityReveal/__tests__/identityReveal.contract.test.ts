/**
 * Contract: the identity reveal is one timeline, one palette and CSS motion alone (plan §6, §9.1).
 *
 * - No sound: nothing in the reveal imports audio.
 * - No script clock: no timers or WAAPI; the key unlocks on its own keyframe's `animationend`.
 * - Every time in the sheets is a token: the reveal timeline or the shared motion scale.
 * - No faction drives a colour or an attribute (anti-peek: every role looks the same until read).
 * - A narrow screen scales nothing: facts wrap beside or below the physical card.
 * - The card is dealt from the deck: the deck's place and the deal's start are one pair, on the
 *   card's own row, never a screen size.
 * - An undercover word (up to 16 characters) never reaches the name plate; the
 *   word card's plate is the constant 「你的词」 and the word wraps with the other facts.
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

const sheet = readFileSync(join(DIR, 'IdentityRevealDialog.css'), 'utf-8');
const tokens = readFileSync(join(DIR, '../../../../theme/tokens.css'), 'utf-8');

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
    const PAIR = 'var(--size-identity-reveal-deal-from-x) var(--size-identity-reveal-deal-drop)';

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
      expect(declaration(deck, 'grid-area')).toBe(declaration(card, 'grid-area'));
      for (const layer of [card, deck]) expect(declaration(layer, 'place-self')).toBe('center');
    });

    it('reads no screen size for the deal', () => {
      expect(sheet).not.toMatch(/deal[^}]*--size-identity-reveal-stage-width/);
      expect(block('@keyframes identity-reveal-deal')).not.toMatch(/\d+px/);
    });
  });

  describe('a narrower screen reflows the facts, never scales', () => {
    it('scales and zooms nothing, and lets the word wrap inside the column', () => {
      for (const layout of [
        '.identity-reveal',
        '.identity-reveal-stage',
        '.identity-reveal-top',
        '.identity-reveal-info',
        '.identity-reveal-pile',
        '.identity-reveal-card',
      ]) {
        expect(block(layout), layout).not.toMatch(/(^|[;{\s])(scale|zoom|transform)\s*:/);
      }
      expect(sheet).not.toMatch(/(^|[;{\s])(scale|zoom)\s*:/);
      const word = block(
        ".identity-reveal-info-row > dd[data-emphasis='word'],\n.identity-reveal-info-row > dd[data-emphasis='long-word']",
      );
      expect(word).not.toMatch(/white-space\s*:\s*nowrap/);
      expect(declaration(word, 'overflow-wrap')).toBe('anywhere');
    });
  });

  it('never puts an undercover word on the plate', () => {
    const dialog = readFileSync(join(DIR, 'IdentityRevealDialog.tsx'), 'utf-8');
    expect(dialog).toMatch(/const WORD_CARD_PLATE = '你的词';/);
    expect(dialog).toMatch(/plate: WORD_CARD_PLATE,/);
    expect(dialog).not.toMatch(/plate: face\.word/);
  });
});
