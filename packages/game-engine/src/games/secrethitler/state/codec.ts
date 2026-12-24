/** Separate Secrethitler codecs for authority and viewer snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseSecrethitlerState } from './parseState';
import { parseSecrethitlerView } from './parseView';
import type { SecrethitlerState } from './types';
import type { SecrethitlerView } from './view';

export const SECRETHITLER_STATE_CODEC = {
  gameType: 'secrethitler',
  parse: parseSecrethitlerState,
} satisfies GameStateCodec<SecrethitlerState>;

export const SECRETHITLER_VIEW_CODEC = {
  gameType: 'secrethitler',
  parse: parseSecrethitlerView,
} satisfies GameStateCodec<SecrethitlerView>;
