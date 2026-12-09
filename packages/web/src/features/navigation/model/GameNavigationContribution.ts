/** Game-owned root-route definitions and their bound client screens. */

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';
import type React from 'react';

export type GameNavigationRouteKind = 'config' | 'guide';

export interface GameNavigationRoute<TParams extends object = object> {
  readonly parseParams: (params: unknown) => TParams;
}

export interface GameNavigationDefinition<
  TGameType extends string = GameType,
  TConfig extends GameNavigationRoute = GameNavigationRoute,
  TGuide extends GameNavigationRoute = GameNavigationRoute,
> {
  readonly gameType: TGameType;
  readonly config: TConfig;
  readonly guide: TGuide;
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

export function defineGameNavigation<
  const TGameType extends string,
  const TConfig extends GameNavigationRoute,
  const TGuide extends GameNavigationRoute,
>(
  definition: GameNavigationDefinition<TGameType, TConfig, TGuide>,
): GameNavigationDefinition<TGameType, TConfig, TGuide> {
  return definition;
}

export function bindGameNavigation<TDefinition extends GameNavigationDefinition<string>>(
  definition: TDefinition,
  screens: GameNavigationScreenBindings,
): GameNavigationContribution<TDefinition['gameType']> {
  return {
    gameType: definition.gameType,
    config: { parseParams: definition.config.parseParams, Screen: screens.config },
    guide: { parseParams: definition.guide.parseParams, Screen: screens.guide },
  };
}
