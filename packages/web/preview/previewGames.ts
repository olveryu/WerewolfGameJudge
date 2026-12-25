import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { type ComponentType, lazy } from 'react';

import { drawbluffPreview } from './drawbluffPreview';
import { foreheadPreview } from './foreheadPreview';
import { moreScenarios } from './moreScenarios';
import { storyPreview, wolfPreview } from './scenarios';
import { secrethitlerPreview } from './secrethitlerPreview';
import { independentToolboxPreview, toolboxPreview } from './toolboxPreview';
import { uiGroups } from './uiScenes';

export type PreviewPage = 'home' | 'config' | 'room';

export interface PreviewPopulation {
  readonly otherPlayers: number;
  readonly seatedOthers: number;
}

export const defaultPreviewPopulation: PreviewPopulation = { otherPlayers: 3, seatedOthers: 3 };

interface PreviewOption {
  readonly id: string;
  readonly label: string;
}

/** A game supplies its scenarios and real page composition; the host supplies the controls. */
export interface PreviewGame {
  readonly id: string;
  readonly product?: boolean;
  /** Non-room pages and design-only prototypes have no engine state. */
  readonly buildState:
    ((phase: string, population: PreviewPopulation) => BaseGameState<GameType>) | null;
  readonly label: string;
  readonly phases: readonly PreviewOption[];
  readonly viewers: (phase: string) => readonly PreviewOption[];
  /** Whether the scenario honours the simulated room population controls. */
  readonly supportsPopulation: boolean;
  readonly Screen: ComponentType<{
    readonly phase: string;
    readonly viewer: string;
    readonly page: PreviewPage;
    readonly population: PreviewPopulation;
  }>;
}

const ProductScreen = lazy(() => import('./ProductScreen'));
const productPages: PreviewGame[] = uiGroups.map((group) => ({
  ...group,
  product: true,
  buildState: null,
  supportsPopulation: false,
  viewers: () => [{ id: 'preview', label: '离线预览' }],
  Screen: ProductScreen,
}));

export const previewGames: readonly PreviewGame[] = [
  secrethitlerPreview,
  ...productPages,
  wolfPreview,
  storyPreview,
  toolboxPreview,
  independentToolboxPreview,
  drawbluffPreview,
  foreheadPreview,
  ...moreScenarios,
];

export function getPreviewGame(id: string): PreviewGame {
  const game = previewGames.find((candidate) => candidate.id === id);
  if (game === undefined) throw new Error(`Unknown preview game: ${id}`);
  return game;
}
