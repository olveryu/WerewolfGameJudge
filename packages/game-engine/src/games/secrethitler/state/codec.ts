/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseSecrethitlerState } from './parseState';
import type { SecrethitlerState } from './types';

export const SECRETHITLER_STATE_CODEC = {
  gameType: 'secrethitler',
  parse: parseSecrethitlerState,
} satisfies GameStateCodec<SecrethitlerState>;
