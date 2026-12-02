/**
 * Contract: the Avalon assistant context is a projection of the viewer's own view model, for
 * every reachable phase and every seat. What a seat knows about others (evil peers, Merlin's and
 * Percival's sight, the lady result) comes only from that viewer's view model.
 */

import { expectContextProjectsViewModel } from '../../../../platform/assistant/__tests__/contextProjection';
import { type AvalonTestGame, game } from '../../__tests__/avalonGameDriver';
import { getAvalonViewModel } from '../../domain/visibility';
import { AVALON_PHASES, type AvalonState } from '../../state/types';
import { avalonAssistantContextSchema, buildAvalonAssistantContext } from '../context';

const PLAYERS = 9;

/** Records the state after every command, system settles included. */
function record(current: AvalonTestGame): AvalonState[] {
  const states: AvalonState[] = [current.state];
  const { session } = current;
  const { send, sendAs } = session;
  session.send = (...args) => {
    const next = send(...args);
    states.push(next);
    return next;
  };
  session.sendAs = (...args) => {
    const next = sendAs(...args);
    states.push(next);
    return next;
  };
  return states;
}

function playedStates(): AvalonState[] {
  const current = game({ numberOfPlayers: PLAYERS });
  const states = record(current);
  current.startGame();
  current.passNight();
  const good = current.goodSeats();
  const team = (size: number) => good.slice(0, size);
  const success = (seats: readonly number[]) =>
    Object.fromEntries(seats.map((seat) => [seat, 'success' as const]));
  current.passQuestRound(team(3), success(team(3)));
  current.passQuestRoundAndLady(team(4), success(team(4)));
  current.passQuestRound(team(4), success(team(4)));
  if (current.phase().kind !== 'assassin') throw new Error('Expected the assassin phase');
  current.accuse(current.seatOfRole('merlin'));
  return states;
}

const states = playedStates();

describe('Avalon assistant context visibility', () => {
  it('the played fixture reaches every phase', () => {
    expect(new Set(states.map((state) => state.phase.kind))).toEqual(new Set(AVALON_PHASES));
  });

  it('projects only the viewer’s own view model, for every phase and seat', () => {
    for (const state of states) {
      for (let seat = 0; seat < PLAYERS; seat += 1) {
        const viewModel = getAvalonViewModel(state, seat);
        const context = avalonAssistantContextSchema.parse(buildAvalonAssistantContext(viewModel));
        expectContextProjectsViewModel(context, viewModel);
        expect(context.evilPeers).toEqual(viewModel.evilPeers);
        expect(context.merlinSees).toEqual(viewModel.merlinSees);
        expect(context.percivalSees).toEqual(viewModel.percivalSees);
        expect(context.myLadyResult).toEqual(viewModel.ladyCheckResult);
      }
    }
  });
});
