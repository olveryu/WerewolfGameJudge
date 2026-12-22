/** Pictionary runtime state codec shared by persistence and network boundaries. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { decodePictionaryState, parsePictionaryState } from './parseState';
import type { PictionaryState } from './types';

export const PICTIONARY_STATE_CODEC = {
  gameType: 'pictionary',
  parse: parsePictionaryState,
} satisfies GameStateCodec<PictionaryState>;

export const PICTIONARY_VIEW_CODEC = {
  gameType: 'pictionary',
  parse: (value: unknown) => decodePictionaryState(value, true),
} satisfies GameStateCodec<PictionaryState>;
