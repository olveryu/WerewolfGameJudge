/**
 * Contract: the Werewolf assistant context is a projection of the viewer's own view model, for
 * every played status and every seat. A disguised seer (drunk, mirror) is told it is the seer,
 * so its context names the shown role, never the real one.
 */

import { expectContextProjectsViewModel } from '../../../../platform/assistant/__tests__/contextProjection';
import { createGame } from '../../__tests__/boards/gameFactory';
import { driveNight } from '../../__tests__/boards/nightDriver';
import { GameStatus } from '../../domain/models/GameStatus';
import { getWerewolfShownRoleId, type RoleId } from '../../domain/models/roles';
import { getWerewolfViewModel } from '../../domain/visibility';
import type { GameState } from '../../public';
import { buildWerewolfAssistantContext, werewolfAssistantContextSchema } from '../context';

const DISGUISED_BOARD = [
  'villager',
  'villager',
  'villager',
  'wolf',
  'wolf',
  'wolf',
  'darkWolfKing',
  'seer',
  'mirrorSeer',
  'drunkSeer',
  'witch',
  'guard',
] as const satisfies readonly RoleId[];
const DISGUISED_ROLES: readonly RoleId[] = ['mirrorSeer', 'drunkSeer'];

function playedStates(): GameState[] {
  const game = createGame([...DISGUISED_BOARD]);
  const states = [game.getGameState()];
  driveNight(game, {});
  states.push(game.getGameState());
  return states;
}

const states = playedStates();

describe('Werewolf assistant context visibility', () => {
  it('the fixture covers the dealt night and its end', () => {
    expect(states.map((state) => state.status)).toEqual([GameStatus.Ongoing, GameStatus.Ended]);
  });

  it('the fixture deals both disguised seers', () => {
    const [dealt] = states;
    if (dealt === undefined) throw new Error('No dealt state');
    const dealtRoles = Object.values(dealt.players).map((player) => player?.role);
    for (const role of DISGUISED_ROLES) expect(dealtRoles).toContain(role);
  });

  it('projects only the viewer’s own view model, naming the shown role', () => {
    for (const state of states) {
      for (const seatText of Object.keys(state.players)) {
        const seat = Number(seatText);
        const viewModel = getWerewolfViewModel(state, { seat, isHost: false });
        if (viewModel.myRole === null) throw new Error(`Seat ${seat} has no dealt role`);
        const shownRole = getWerewolfShownRoleId(viewModel.myRole);
        const context = werewolfAssistantContextSchema.parse(
          buildWerewolfAssistantContext(viewModel),
        );
        expectContextProjectsViewModel(context, viewModel, { derived: [shownRole] });
        expect(context.myRoleId).toBe(shownRole);
        if (DISGUISED_ROLES.includes(viewModel.myRole)) {
          expect(context.myRoleId).toBe('seer');
          const { boardRoleIds: _publicBoard, ...personal } = context;
          for (const role of DISGUISED_ROLES) expect(JSON.stringify(personal)).not.toContain(role);
        }
      }
    }
  });
});
