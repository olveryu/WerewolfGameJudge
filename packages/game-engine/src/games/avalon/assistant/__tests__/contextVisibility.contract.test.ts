/**
 * Contract: the Avalon assistant context carries exactly what the rules let the viewer know.
 * Expectations are derived here from the dealt roles and the written rules, never from the
 * engine's own visibility code, so a leak in the engine or the context builder fails this test.
 *
 * Rules (each cited at the engine source that implements it):
 * - Evil (except Oberon) see each other, never Oberon; Oberon sees no one
 *   (`domain/rules.ts:63`, participants `domain/nightSteps.ts:98-100`).
 * - Merlin sees every evil seat except Mordred, Oberon included (`domain/rules.ts:71`).
 * - Percival sees Merlin and Morgana together (`domain/rules.ts:73`).
 * - Each sight exists only during its own night step and only for that role
 *   (`domain/visibility.ts:343-358`).
 * - A lady result goes only to the holder once a target is picked (`domain/visibility.ts:395-407`).
 */

import { type AvalonTestGame, game } from '../../__tests__/avalonGameDriver';
import type { AvalonNightStep, AvalonRoleId, AvalonState } from '../../state/types';
import { projectAvalonStateForUser } from '../../state/view';
import {
  type AvalonAssistantContext,
  avalonAssistantContextSchema,
  buildAvalonAssistantContext,
} from '../context';

/** The 10-player board: Merlin, Percival, 4 loyal servants, Morgana, Assassin, Mordred, Oberon. */
const PLAYERS = 10;
const EVIL: ReadonlySet<AvalonRoleId> = new Set([
  'morgana',
  'assassin',
  'mordred',
  'oberon',
  'minion',
]);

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
const roles = states.at(-1)?.roles ?? {};
const seatsOf = (matches: (role: AvalonRoleId) => boolean) =>
  Object.entries(roles)
    .filter(([, role]) => matches(role))
    .map(([seat]) => Number(seat));

function nightStep(state: AvalonState): AvalonNightStep | null {
  return state.phase.kind === 'night' ? (state.phase.steps.current?.stepId ?? null) : null;
}

type Sight = Pick<
  AvalonAssistantContext,
  'evilPeers' | 'merlinSees' | 'percivalSees' | 'myLadyResult'
>;

/** What the rules let `seat` know in `state`, from the dealt roles alone. */
function expectedSight(state: AvalonState, seat: number): Sight {
  const role = roles[seat];
  const step = nightStep(state);
  const sight: Sight = {
    evilPeers: null,
    merlinSees: null,
    percivalSees: null,
    myLadyResult: null,
  };
  if (role === undefined) throw new Error(`Seat ${seat} has no role`);
  if (step === 'evilReveal' && EVIL.has(role) && role !== 'oberon') {
    sight.evilPeers = seatsOf((other) => EVIL.has(other) && other !== 'oberon').filter(
      (other) => other !== seat,
    );
  }
  if (step === 'merlinReveal' && role === 'merlin') {
    sight.merlinSees = seatsOf((other) => EVIL.has(other) && other !== 'mordred');
  }
  if (step === 'percivalReveal' && role === 'percival') {
    sight.percivalSees = seatsOf((other) => other === 'merlin' || other === 'morgana');
  }
  if (
    state.phase.kind === 'lady' &&
    state.phase.holderSeat === seat &&
    state.phase.targetSeat !== null
  ) {
    const target = roles[state.phase.targetSeat];
    if (target === undefined) throw new Error('Lady target has no role');
    sight.myLadyResult = {
      targetSeat: state.phase.targetSeat,
      faction: EVIL.has(target) ? 'evil' : 'good',
    };
  }
  return sight;
}

function contextOf(state: AvalonState, seat: number | null): AvalonAssistantContext {
  const view = projectAvalonStateForUser(
    state,
    seat === null ? 'spectator' : seat === 0 ? 'host' : `u${seat}`,
  );
  return avalonAssistantContextSchema.parse(buildAvalonAssistantContext(view));
}

describe('Avalon assistant context visibility', () => {
  it('keeps night knowledge and lady results out of the spectator projection throughout play', () => {
    for (const state of states) {
      expect(contextOf(state, null)).toMatchObject({
        phase: state.phase.kind,
        mySeat: null,
        myRole: null,
        evilPeers: null,
        merlinSees: null,
        percivalSees: null,
        myLadyResult: null,
      });
    }
  });

  it('the fixture deals Oberon and Mordred and reaches every night step and a lady result', () => {
    expect(new Set(Object.values(roles))).toEqual(
      new Set(['merlin', 'percival', 'loyalServant', 'morgana', 'assassin', 'mordred', 'oberon']),
    );
    expect(new Set(states.map(nightStep))).toEqual(
      new Set([null, 'evilReveal', 'merlinReveal', 'percivalReveal']),
    );
    expect(
      states.some((state) => state.phase.kind === 'lady' && state.phase.targetSeat !== null),
    ).toBe(true);
  });

  it('gives each seat exactly the sight the rules allow, in every played state', () => {
    for (const state of states) {
      for (let seat = 0; seat < PLAYERS; seat += 1) {
        const context = contextOf(state, seat);
        const { evilPeers, merlinSees, percivalSees, myLadyResult } = context;
        expect({ evilPeers, merlinSees, percivalSees, myLadyResult }).toEqual(
          expectedSight(state, seat),
        );
        expect(context.myRole).toBe(state.phase.kind === 'lobby' ? null : roles[seat]);
      }
    }
  });

  it('keeps Oberon hidden from the evil team and blind himself, and Mordred hidden from Merlin', () => {
    const evilRevealState = states.find((state) => nightStep(state) === 'evilReveal');
    const merlinRevealState = states.find((state) => nightStep(state) === 'merlinReveal');
    if (evilRevealState === undefined || merlinRevealState === undefined) {
      throw new Error('The fixture skipped a night step');
    }
    const [oberon] = seatsOf((role) => role === 'oberon');
    const [mordred] = seatsOf((role) => role === 'mordred');
    const [merlin] = seatsOf((role) => role === 'merlin');
    if (oberon === undefined || mordred === undefined || merlin === undefined) {
      throw new Error('The board lacks Oberon, Mordred or Merlin');
    }
    expect(contextOf(evilRevealState, oberon).evilPeers).toBeNull();
    expect(contextOf(evilRevealState, mordred).evilPeers).not.toContain(oberon);
    expect(contextOf(merlinRevealState, merlin).merlinSees).toContain(oberon);
    expect(contextOf(merlinRevealState, merlin).merlinSees).not.toContain(mordred);
  });
});
