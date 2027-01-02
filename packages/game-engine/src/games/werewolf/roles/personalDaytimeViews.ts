import { GameStatus } from '../domain/models/GameStatus';
import type { GameState } from '../domain/protocol/types';
import { getActiveRoleIds } from './identity';
import { getDawnTransformations, getWerewolfRoleDefinition } from './nightPlan';
import { requireNightResolution } from './nightState';

/** One card in a player's hand on the day after the night, visible to that player alone. */
export interface WerewolfPersonalDaytimeView {
  readonly key: string;
  readonly label: string;
  readonly prompt: string;
  readonly title: string;
  readonly text: string;
}

/**
 * The cards `seat` may open once the host has published the night's deaths. A holder of a
 * declaring role always gets the card, so having it says nothing about what happened.
 */
export function getWerewolfPersonalDaytimeViews(
  state: GameState,
  seat: number | null,
): readonly WerewolfPersonalDaytimeView[] {
  const night = state.nightState;
  if (
    seat === null ||
    night === null ||
    state.lastNightInfoConfirmed !== true ||
    (state.status !== GameStatus.Day && state.status !== GameStatus.Ended)
  ) {
    return [];
  }
  const identity = night.roles.identities[seat];
  if (identity === undefined) return [];
  const declaringRoles = getActiveRoleIds(identity).flatMap((roleId) => {
    const declaration = getWerewolfRoleDefinition(roleId).personalDaytimeView;
    return declaration === undefined ? [] : [{ roleId, declaration }];
  });
  for (const change of getDawnTransformations(night)) {
    if (change.seat === seat)
      declaringRoles.push({ roleId: change.roleId, declaration: change.view });
  }
  if (declaringRoles.length === 0) return [];
  const resolution = requireNightResolution(night);
  return declaringRoles.map(({ roleId, declaration }) => ({
    key: roleId,
    label: declaration.label,
    prompt: declaration.prompt,
    title: declaration.title,
    text: declaration.content(seat, resolution),
  }));
}
