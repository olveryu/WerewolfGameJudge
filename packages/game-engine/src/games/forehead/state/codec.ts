/**
 * Forehead codecs: the state codec is for Durable Object persistence, decisions and receipts;
 * the view codec is for every network output and client decode.
 */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseForeheadState } from './parseState';
import type { ForeheadState } from './types';
import { type ForeheadView, parseForeheadView } from './view';

export const FOREHEAD_STATE_CODEC = {
  gameType: 'forehead',
  parse: parseForeheadState,
} satisfies GameStateCodec<ForeheadState>;

export const FOREHEAD_VIEW_CODEC = {
  gameType: 'forehead',
  parse: parseForeheadView,
} satisfies GameStateCodec<ForeheadView>;
