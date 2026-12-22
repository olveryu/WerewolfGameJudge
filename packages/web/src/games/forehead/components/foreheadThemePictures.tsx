/** The sample picture of every pack, for the tiles that choose packs. */
import type { ForeheadTheme } from '@game-judge/game-engine/games/forehead/public';
import type { ReactNode } from 'react';

import { presentForeheadTheme } from '@/games/forehead/model/themes';

import { ForeheadCardArt } from './ForeheadCardArt';

const picture = (theme: ForeheadTheme) => (
  <ForeheadCardArt cardId={presentForeheadTheme(theme).sampleCardId} loading="lazy" />
);

export const FOREHEAD_THEME_PICTURES: Readonly<Record<ForeheadTheme, ReactNode>> = {
  animals: picture('animals'),
  objects: picture('objects'),
  jobs: picture('jobs'),
};
