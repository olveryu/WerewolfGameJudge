/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseDecryptoState } from './parseState';
import type { DecryptoState } from './types';

export const DECRYPTO_STATE_CODEC = {
  gameType: 'decrypto',
  parse: parseDecryptoState,
} satisfies GameStateCodec<DecryptoState>;
