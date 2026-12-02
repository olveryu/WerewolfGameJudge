/**
 * Decrypto codecs: the state codec is for Durable Object persistence, decisions and receipts;
 * the view codec is for every network output and client decode.
 */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseDecryptoState } from './parseState';
import type { DecryptoState } from './types';
import { type DecryptoView, parseDecryptoView } from './view';

export const DECRYPTO_STATE_CODEC = {
  gameType: 'decrypto',
  parse: parseDecryptoState,
} satisfies GameStateCodec<DecryptoState>;

export const DECRYPTO_VIEW_CODEC = {
  gameType: 'decrypto',
  parse: parseDecryptoView,
} satisfies GameStateCodec<DecryptoView>;
