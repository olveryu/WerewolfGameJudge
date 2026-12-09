/** Game-owned root-route definitions and their bound client screens. */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type React from 'react';

export type GameNavigationRouteKind = 'config' | 'guide';

export interface GameNavigationRoute<TParams extends object = object> {
  readonly parseParams: (params: unknown) => TParams;
}

export interface GameNavigationDefinition<TGameType extends string = GameType> {
  readonly gameType: TGameType;
  readonly config: GameNavigationRoute;
  readonly guide: GameNavigationRoute;
}

export interface GameNavigationCapability extends GameNavigationRoute {
  readonly Screen: React.ComponentType;
}

export interface GameNavigationContribution<TGameType extends string = GameType> {
  readonly gameType: TGameType;
  readonly config: GameNavigationCapability;
  readonly guide: GameNavigationCapability;
}

export type GameNavigationScreenBindings = {
  readonly [TRouteKind in GameNavigationRouteKind]: React.ComponentType;
};

export function defineGameNavigation<const TGameType extends string>(
  definition: GameNavigationDefinition<TGameType>,
): GameNavigationDefinition<TGameType> {
  return definition;
}

export function bindGameNavigation<TGameType extends string>(
  definition: GameNavigationDefinition<TGameType>,
  screens: GameNavigationScreenBindings,
): GameNavigationContribution<TGameType> {
  return {
    gameType: definition.gameType,
    config: { parseParams: definition.config.parseParams, Screen: screens.config },
    guide: { parseParams: definition.guide.parseParams, Screen: screens.guide },
  };
}
