/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseAvalonState } from './parseState';
import type { AvalonState } from './types';

export const AVALON_STATE_CODEC = {
  gameType: 'avalon',
  parse: parseAvalonState,
} satisfies GameStateCodec<AvalonState>;
