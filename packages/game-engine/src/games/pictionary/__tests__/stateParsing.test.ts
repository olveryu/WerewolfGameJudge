/** Pictionary persisted-state duration decoding contracts. */

import type { CreateGameContext } from '../../../platform/engine';
import { pictionaryEngine } from '../engine';
import { parsePictionaryState } from '../state/parseState';
import { DEFAULT_PICTIONARY_CONFIG } from '../state/types';

const CREATE_CONTEXT: CreateGameContext = {
  roomCode: '2468',
  hostUserId: 'user-0',
  nowMs: 1_000,
  commandId: 'create-room',
};

describe('Pictionary state parsing', () => {
  it.each([3, 5, 7, 10])('preserves a hold of %i seconds', (galleryItemDurationSeconds) => {
    const state = pictionaryEngine.createInitialState(DEFAULT_PICTIONARY_CONFIG, CREATE_CONTEXT);
    const decoded = parsePictionaryState({
      ...state,
      config: { ...state.config, galleryItemDurationSeconds },
    });
    expect(decoded.config.galleryItemDurationSeconds).toBe(galleryItemDurationSeconds);
  });

  it.each([null, 8])('rejects a hold of %s', (galleryItemDurationSeconds) => {
    const state = pictionaryEngine.createInitialState(DEFAULT_PICTIONARY_CONFIG, CREATE_CONTEXT);
    const invalidState = {
      ...state,
      config: { ...state.config, galleryItemDurationSeconds },
    };

    expect(() => parsePictionaryState(invalidState)).toThrow(
      'PictionaryState.config.galleryItemDurationSeconds must be a supported value (揭晓后停留不在可选范围内)',
    );
  });

  it('accepts the current state for persistence and transport', () => {
    const state = pictionaryEngine.createInitialState(DEFAULT_PICTIONARY_CONFIG, CREATE_CONTEXT);
    expect(parsePictionaryState(state)).toEqual(state);
  });
});
