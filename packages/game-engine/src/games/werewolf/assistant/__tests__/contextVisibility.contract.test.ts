/**
 * Contract: the Werewolf assistant context carries exactly what the viewer knows: the public board,
 * their own seat and the role they were shown. A disguised seer (drunk, mirror) is shown the seer
 * (`roles/drunkSeer.ts:35`, `roles/mirrorSeer.ts:34`), so its context names the seer, never the
 * real role. Expectations are derived here from the dealt roles and that written disguise table,
 * never from the engine's own display code.
 */

import { createGame } from '../../__tests__/boards/gameFactory';
import { driveNight } from '../../__tests__/boards/nightDriver';
import { GameStatus } from '../../domain/models/GameStatus';
import type { RoleId } from '../../domain/models/roles';
import { getWerewolfViewModel } from '../../domain/visibility';
import type { GameState } from '../../public';
import {
  buildWerewolfAssistantContext,
  type WerewolfAssistantContext,
  werewolfAssistantContextSchema,
} from '../context';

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
/** The rules' disguises: what the holder of each role is told they are. */
const SHOWN_AS: Readonly<Partial<Record<RoleId, RoleId>>> = {
  mirrorSeer: 'seer',
  drunkSeer: 'seer',
};

function playedStates(): GameState[] {
  const game = createGame([...DISGUISED_BOARD]);
  const states = [game.getGameState()];
  driveNight(game, {});
  states.push(game.getGameState());
  return states;
}

const states = playedStates();

function expectedContext(state: GameState, seat: number): WerewolfAssistantContext {
  const role = state.players[seat]?.role;
  if (role === undefined || role === null) throw new Error(`Seat ${seat} has no dealt role`);
  return {
    status: state.status,
    mySeat: seat,
    myRoleId: SHOWN_AS[role] ?? role,
    playerCount: DISGUISED_BOARD.length,
    // The public board is a set of roles; its order carries nothing.
    boardRoleIds: [...new Set(DISGUISED_BOARD)].sort(),
  };
}

describe('Werewolf assistant context visibility', () => {
  it('shows an unseated host the public board without a dealt role', () => {
    for (const state of states) {
      const context = werewolfAssistantContextSchema.parse(
        buildWerewolfAssistantContext(getWerewolfViewModel(state, { seat: null, isHost: true })),
      );
      expect(context).toMatchObject({ mySeat: null, myRoleId: null, status: state.status });
      expect(context.boardRoleIds.sort()).toEqual([...new Set(DISGUISED_BOARD)].sort());
    }
  });

  it('the fixture covers the dealt night and its end, with both disguised seers dealt', () => {
    expect(states.map((state) => state.status)).toEqual([GameStatus.Ongoing, GameStatus.Ended]);
    const [dealt] = states;
    if (dealt === undefined) throw new Error('No dealt state');
    const dealtRoles = Object.values(dealt.players).map((player) => player?.role);
    for (const role of Object.keys(SHOWN_AS)) expect(dealtRoles).toContain(role);
  });

  it('gives each seat the public board, its own seat and the role it was shown', () => {
    for (const state of states) {
      for (const seatText of Object.keys(state.players)) {
        const seat = Number(seatText);
        const context = werewolfAssistantContextSchema.parse(
          buildWerewolfAssistantContext(getWerewolfViewModel(state, { seat, isHost: false })),
        );
        expect({ ...context, boardRoleIds: [...context.boardRoleIds].sort() }).toEqual(
          expectedContext(state, seat),
        );
      }
    }
  });
});
