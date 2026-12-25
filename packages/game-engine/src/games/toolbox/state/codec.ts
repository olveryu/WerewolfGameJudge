/** The same strict state codec is used for storage and shared room snapshots. */

import type { GameStateCodec } from '../../../platform/protocol/roomSnapshot';
import { parseToolboxState } from './parseState';
import type { ToolboxState } from './types';

export const TOOLBOX_STATE_CODEC = {
  gameType: 'toolbox',
  parse: parseToolboxState,
} satisfies GameStateCodec<ToolboxState>;
