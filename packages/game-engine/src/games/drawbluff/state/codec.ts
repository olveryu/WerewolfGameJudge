/** Drawbluff runtime state codec shared by persistence and network boundaries. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseDrawbluffState } from './parseState';
import type { DrawbluffState } from './types';
import { type DrawbluffView, parseDrawbluffView } from './view';

export const DRAWBLUFF_STATE_CODEC = {
  gameType: 'drawbluff',
  parse: parseDrawbluffState,
} satisfies GameStateCodec<DrawbluffState>;

export const DRAWBLUFF_VIEW_CODEC = {
  gameType: 'drawbluff',
  parse: parseDrawbluffView,
} satisfies GameStateCodec<DrawbluffView>;
