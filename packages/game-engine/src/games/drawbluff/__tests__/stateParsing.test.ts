/** State parsing round-trips the current shape and rejects foreign game identity. */

import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';
import { drawbluffArmedVoteSession, drawbluffVotingSession } from './votingSession';

/** The persisted JSON of a state, with its match edited. */
function withMatch(state: unknown, edit: (match: Record<string, unknown>) => void): unknown {
  const persisted = JSON.parse(JSON.stringify(state)) as { match: Record<string, unknown> };
  edit(persisted.match);
  return persisted;
}

describe('Drawbluff state parser', () => {
  it('accepts a lobby state unchanged', () => {
    const state = drawbluffEngine.createInitialState(
      { ...DEFAULT_DRAWBLUFF_CONFIG },
      { roomCode: '1234', hostUserId: 'host', nowMs: 0, commandId: 'create' },
    );
    const persisted = JSON.parse(JSON.stringify(state)) as unknown;
    expect(parseDrawbluffState(persisted)).toEqual(state);
  });

  it('rejects a state carrying another game identity', () => {
    const state = drawbluffEngine.createInitialState(
      { ...DEFAULT_DRAWBLUFF_CONFIG },
      { roomCode: '1234', hostUserId: 'host', nowMs: 0, commandId: 'create' },
    );
    const foreign = { ...(JSON.parse(JSON.stringify(state)) as object), gameType: 'werewolf' };
    expect(() => parseDrawbluffState(foreign)).toThrow();
  });

  it('round-trips a vote countdown that is armed only once every guesser has voted', () => {
    const open = drawbluffVotingSession().session.state;
    const armed = drawbluffArmedVoteSession().session.state;
    expect(open.match?.deadlineAt).toBeNull();
    expect(parseDrawbluffState(JSON.parse(JSON.stringify(open)))).toEqual(open);
    expect(parseDrawbluffState(JSON.parse(JSON.stringify(armed)))).toEqual(armed);
  });

  it('rejects a vote countdown that disagrees with the votes or the stage', () => {
    const { session, deadlineAt } = drawbluffArmedVoteSession();
    const armed = session.state;
    // A countdown with a guesser still to vote.
    expect(() => parseDrawbluffState(withMatch(armed, (match) => (match.votes = [])))).toThrow(
      'Invalid Drawbluff settle countdown',
    );
    // Every guesser voted, yet no countdown.
    expect(() =>
      parseDrawbluffState(withMatch(armed, (match) => (match.deadlineAt = null))),
    ).toThrow('Invalid Drawbluff settle countdown');
    // A countdown outside the vote.
    session.setNow(deadlineAt);
    session.sendAs({ type: 'drawbluff.phase.settleExpired' }, session.systemContext('settle'));
    expect(session.state.match?.stage).toBe('reveal');
    expect(() =>
      parseDrawbluffState(withMatch(session.state, (match) => (match.deadlineAt = deadlineAt))),
    ).toThrow('Invalid Drawbluff settle countdown');
  });

  it('rejects a persisted match without the vote countdown field', () => {
    const open = drawbluffVotingSession().session.state;
    expect(() =>
      parseDrawbluffState(withMatch(open, (match) => delete match.deadlineAt)),
    ).toThrow();
  });
});
