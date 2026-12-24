/** Durable state and player snapshots have separate wire contracts. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseAvalonState } from './parseState';
import type { AvalonState } from './types';
import { type AvalonView, parseAvalonView } from './view';

export const AVALON_STATE_CODEC = {
  gameType: 'avalon',
  parse: parseAvalonState,
} satisfies GameStateCodec<AvalonState>;

export const AVALON_VIEW_CODEC = {
  gameType: 'avalon',
  parse: parseAvalonView,
} satisfies GameStateCodec<AvalonView>;
