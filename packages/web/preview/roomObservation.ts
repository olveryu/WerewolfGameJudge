import type { BaseGameState } from '../../game-engine/src/platform/protocol/roomSnapshot';

/** Read the actual engine phase and human occupant, including unseated hosts and non-roster tools. */
export function roomObservation(state: BaseGameState<string>, viewer: string) {
  const phase = 'status' in state ? state.status : 'phase' in state ? state.phase : undefined;
  const stage = phase && typeof phase === 'object' && 'kind' in phase ? phase.kind : phase;
  if (typeof stage !== 'string') throw new Error(`Unknown room phase for ${state.gameType}`);
  const roster = 'roster' in state ? state.roster : undefined;
  if (state.gameType !== 'toolbox' && (!roster || typeof roster !== 'object'))
    throw new Error(`Missing roster for ${state.gameType}`);
  const entry =
    roster && typeof roster === 'object'
      ? Object.entries(roster).find(
          ([, value]: [string, unknown]) =>
            value && typeof value === 'object' && 'userId' in value && value.userId === viewer,
        )
      : undefined;
  // Toolbox projects members in join order, not by seat number.
  const seat = state.gameType !== 'toolbox' && entry ? Number(entry[0]) : null;
  return {
    group: state.gameType,
    scene: stage,
    viewer,
    seat,
    actor:
      viewer === state.hostUserId
        ? seat === null && state.gameType !== 'toolbox'
          ? 'host-spectator'
          : 'host'
        : seat === null
          ? 'spectator'
          : 'player',
  };
}
