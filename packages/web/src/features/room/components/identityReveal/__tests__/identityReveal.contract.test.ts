/**
 * Contract: the identity reveal is one timeline, one palette and CSS motion alone (plan §6, §9.1).
 *
 * - No sound: nothing in the reveal imports audio.
 * - No script clock: no timers or WAAPI; the key unlocks on its own keyframe's `animationend`.
 * - Every time in the sheets is a token: the reveal timeline or the shared motion scale.
 * - No faction drives a colour or an attribute (anti-peek: every role looks the same until read).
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
  it('covers both components and both sheets', () => {
    expect(scripts.map((source) => source.file).sort()).toEqual([
      'IdentityRevealDialog.tsx',
      'IdentitySkillBox.tsx',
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
});
