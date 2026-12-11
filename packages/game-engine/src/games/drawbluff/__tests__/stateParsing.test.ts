/** State parsing round-trips the current shape and rejects foreign game identity. */

import { drawbluffEngine } from '../engine';
import { parseDrawbluffState } from '../state/parseState';
import { DEFAULT_DRAWBLUFF_CONFIG } from '../state/types';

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
});
