/**
 * Live scene previews and stills. A page's one scene canvas lies over the whole page and draws a
 * single live look (the appearance hero, the settings profile, the profile card, the stills' bake
 * bench); every grid that scrolls, and every pack card, shows its stage-drawn rewards as DOM stills
 * (`RewardStill`), which scroll, clip and stack with their cell. On the appearance page the canvas
 * stays above any cell, the lifted (selected) one included, so a cell scrolled under the hero never
 * covers the hero's drawing.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC_DIR = join(import.meta.dirname, '..');

function read(path: string): string {
  return readFileSync(join(SRC_DIR, path), 'utf8');
}

function layer(name: string): number {
  const match = new RegExp(`--${name}:\\s*(\\d+);`).exec(read('theme/tokens.css'));
  if (!match?.[1]) throw new Error(`Missing --${name} in tokens.css`);
  return Number(match[1]);
}

/** The declarations of the first rule whose selector is exactly `selector`. */
function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`Missing rule ${selector}`);
  return css.slice(start, css.indexOf('}', start));
}

/** The only modules that put live previews on the scene canvas: each shows one look, not a grid. */
const LIVE_PREVIEW_HOSTS = [
  'features/room/components/PlayerProfileCard.tsx',
  'routes/appearance/AppearanceHero.tsx',
  'routes/appearance/AppearancePage.tsx',
  'routes/bench/RewardThumbBench.tsx',
  'routes/settings/SettingsPage.tsx',
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceFiles(path);
    return /\.tsx?$/.test(entry) ? [relative(SRC_DIR, path)] : [];
  });
}

describe('Live scene previews', () => {
  it('are hosted only by single-look surfaces; grids and pack cards show stills', () => {
    const hosts = sourceFiles(SRC_DIR).filter((file) =>
      read(file).includes("from '@/features/product/components/ResidentPreview'"),
    );
    expect(hosts.sort()).toEqual(LIVE_PREVIEW_HOSTS);
  });
});

describe('Appearance page layers', () => {
  it("stacks the hero's scene canvas above a lifted picker cell", () => {
    expect(layer('layer-resident-scene')).toBeGreaterThan(layer('layer-appearance-cell-lifted'));
    expect(
      rule(read('features/product/components/ResidentPreview.css'), '.resident-scene-host'),
    ).toContain('z-index: var(--layer-resident-scene);');
    expect(
      rule(
        read('routes/appearance/AppearancePage.css'),
        "[aria-pressed='true'] > .appearance-cell",
      ),
    ).toContain('z-index: var(--layer-appearance-cell-lifted);');
  });
});
