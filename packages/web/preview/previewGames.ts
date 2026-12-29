import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type { BaseGameState } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { type ComponentType, lazy } from 'react';

import { drawbluffPreview } from './drawbluffPreview';
import { foreheadPreview } from './foreheadPreview';
import { moreScenarios } from './moreScenarios';
import { scenesForRoom } from './roomScenes';
import { storyPreview, wolfPreview } from './scenarios';
import { secrethitlerPreview } from './secrethitlerPreview';
import { toolboxPreview } from './toolboxPreview';
import { uiGroups } from './uiScenes';

export { activateRoomSurface } from './roomScenes';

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
  drawbluffPreview,
  foreheadPreview,
  ...moreScenarios,
];

export function getPreviewGame(id: string): PreviewGame {
  const game = previewGames.find((candidate) => candidate.id === id);
  if (game === undefined) throw new Error(`Unknown preview game: ${id}`);
  return game;
}

/** Enumerate the same links as the workbench without importing React modules in Node. */
export function previewCatalogue() {
  return previewGames.flatMap((game) =>
    game.phases.map((phase) => {
      const viewer = game.viewers(phase.id)[0];
      if (!viewer) throw new Error(`${game.id}/${phase.id}: missing initial viewer`);
      const query = new URLSearchParams({
        game: game.id,
        phase: phase.id,
        viewer: viewer.id,
        page: 'room',
        embedded: '1',
      });
      return {
        group: game.id,
        scene: phase.id,
        label: phase.label,
        link: `/preview/?${query}`,
        room: !game.product,
      };
    }),
  );
}

export function roomScenes() {
  return previewGames.filter((game) => !game.product).flatMap(scenesForRoom);
}
