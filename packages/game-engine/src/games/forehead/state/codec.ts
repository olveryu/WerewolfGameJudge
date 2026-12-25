/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseForeheadState } from './parseState';
import type { ForeheadState } from './types';

export const FOREHEAD_STATE_CODEC = {
  gameType: 'forehead',
  parse: parseForeheadState,
} satisfies GameStateCodec<ForeheadState>;
