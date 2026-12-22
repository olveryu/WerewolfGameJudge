/** The bundled pictures against the engine's packs and the asset catalog. */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { FOREHEAD_THEMES, getForeheadDeck } from '@game-judge/game-engine/games/forehead/public';

import catalog from '../../assets/catalog.json';
import { FOREHEAD_PENALTY_ART, getForeheadCardArt, getForeheadThemeArt } from '../cardArt';
import { presentForeheadTheme } from '../themes';

const ASSETS = join(import.meta.dirname, '../../assets');
const sha256 = (file: string) =>
  createHash('sha256')
    .update(readFileSync(join(ASSETS, file)))
    .digest('hex');

const cards = FOREHEAD_THEMES.flatMap((theme) => getForeheadDeck(theme));

it('has one recorded picture for every card and nothing else', () => {
  expect(catalog.cards.map((entry) => entry.id)).toEqual(cards.map((card) => card.id));
  expect(readdirSync(join(ASSETS, 'cards')).toSorted()).toEqual(
    catalog.cards.map((entry) => basename(entry.file)).toSorted(),
  );
  for (const entry of [...catalog.cards, catalog.penalty]) {
    expect({ file: entry.file, sha256: sha256(entry.file) }).toEqual({
      file: entry.file,
      sha256: entry.sha256,
    });
  }
  expect(new Set(catalog.cards.map((entry) => entry.sha256)).size).toBe(cards.length);
  expect(readFileSync(join(ASSETS, catalog.source.licenseFile), 'utf8')).toContain('MIT License');
});

it('serves local files only, and a whole theme in pack order', () => {
  for (const entry of catalog.cards) {
    expect(getForeheadCardArt(entry.id).split('?')[0]).toContain(`/${entry.file}`);
  }
  for (const theme of FOREHEAD_THEMES) {
    expect(getForeheadThemeArt(theme)).toEqual(
      getForeheadDeck(theme).map((card) => getForeheadCardArt(card.id)),
    );
    // A stable list: the room warms it once, not on every render.
    expect(getForeheadThemeArt(theme)).toBe(getForeheadThemeArt(theme));
  }
  for (const url of [...cards.map((card) => getForeheadCardArt(card.id)), FOREHEAD_PENALTY_ART]) {
    expect(url).not.toMatch(/^(https?:)?\/\/|^data:/);
  }
  expect(() => getForeheadCardArt('A99')).toThrow('[FAIL-FAST]');
});

it('presents each theme by its label, size and sample card', () => {
  expect(FOREHEAD_THEMES.map(presentForeheadTheme)).toEqual([
    { label: '动物', cardCount: 36, sampleCardId: 'A28' },
    { label: '日常物件', cardCount: 36, sampleCardId: 'I01' },
    { label: '职业', cardCount: 36, sampleCardId: 'J02' },
  ]);
});
