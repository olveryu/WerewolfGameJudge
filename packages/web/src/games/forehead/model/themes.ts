/** The packs as settings, lobby and results name them: labels, sizes and sample cards. */

import {
  FOREHEAD_CONFIG_SCHEMA,
  type ForeheadTheme,
  getForeheadDeck,
} from '@game-judge/game-engine/games/forehead/public';

/** The card that stands for a theme in settings and the lobby: panda, alarm clock, astronaut. */
const SAMPLE_CARD_NAMES: Readonly<Record<ForeheadTheme, string>> = {
  animals: '熊猫',
  objects: '闹钟',
  jobs: '宇航员',
};

export interface ForeheadThemePresentation {
  readonly label: string;
  readonly cardCount: number;
  readonly sampleCardId: string;
}

export function presentForeheadTheme(theme: ForeheadTheme): ForeheadThemePresentation {
  const field = FOREHEAD_CONFIG_SCHEMA.fields.themes;
  const option =
    field.kind === 'choiceSet' ? field.options.find((entry) => entry.value === theme) : undefined;
  const deck = getForeheadDeck(theme);
  const sample = deck.find((card) => card.name === SAMPLE_CARD_NAMES[theme]);
  if (option === undefined || sample === undefined) {
    throw new Error(`[FAIL-FAST] Forehead theme ${theme} has no label or sample card`);
  }
  return { label: option.label, cardCount: deck.length, sampleCardId: sample.id };
}

/** 「动物、职业」 */
export function nameForeheadThemes(themes: readonly ForeheadTheme[]): string {
  return themes.map((theme) => presentForeheadTheme(theme).label).join('、');
}

/** Total number of cards in the selected packs. */
export function countForeheadCards(themes: readonly ForeheadTheme[]): number {
  return themes.reduce((total, theme) => total + presentForeheadTheme(theme).cardCount, 0);
}

/** 「2 个词库，共 72 张」 */
export function countForeheadThemes(themes: readonly ForeheadTheme[]): string {
  return `${themes.length} 个词库，共 ${countForeheadCards(themes)} 张`;
}
