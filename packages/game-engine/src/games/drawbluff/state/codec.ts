/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseDrawbluffState } from './parseState';
import type { DrawbluffState } from './types';

export const DRAWBLUFF_STATE_CODEC = {
  gameType: 'drawbluff',
  parse: parseDrawbluffState,
} satisfies GameStateCodec<DrawbluffState>;
