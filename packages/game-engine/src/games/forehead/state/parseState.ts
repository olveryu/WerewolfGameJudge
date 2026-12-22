/** Strict Forehead persistence codec; a malformed state is refused, never repaired. */

import { z } from 'zod';

import { parseConfig } from '../../../platform/config/parseConfig';
import {
  finishObject,
  parseBoolean,
  parseChoice,
  parseInteger,
  parseNonEmptyString,
  parseObject,
} from '../../../platform/protocol/runtimeDecoder';
import { parseRoomRoster } from '../../../platform/room/roster';
import { normalizeForeheadState } from './normalize';
import { foreheadMatchSchema, foreheadResultSchema } from './schemas';
import { FOREHEAD_CONFIG_SCHEMA, FOREHEAD_GAME_TYPE, type ForeheadState } from './types';

const phaseSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('lobby'), endedWithoutSolver: z.boolean() }),
  z.strictObject({ kind: z.literal('playing'), match: foreheadMatchSchema }),
  z.strictObject({ kind: z.literal('ended'), result: foreheadResultSchema }),
]);

/** Restores the complete authoritative state and rejects unknown or malformed fields. */
export function parseForeheadState(value: unknown): ForeheadState {
  const path = 'ForeheadState';
  const raw = parseObject(value, path);
  return normalizeForeheadState(
    finishObject(
      raw,
      {
        gameType: parseChoice(raw.gameType, `${path}.gameType`, [FOREHEAD_GAME_TYPE]),
        roomCode: parseNonEmptyString(raw.roomCode, `${path}.roomCode`),
        hostUserId: parseNonEmptyString(raw.hostUserId, `${path}.hostUserId`),
        config: parseConfig(FOREHEAD_CONFIG_SCHEMA, raw.config, `${path}.config`),
        roster: parseRoomRoster(raw.roster, `${path}.roster`),
        gameSequence: parseInteger(raw.gameSequence, `${path}.gameSequence`),
        phase: phaseSchema.parse(raw.phase),
        phaseRevision: parseInteger(raw.phaseRevision, `${path}.phaseRevision`),
        xpSettled: parseBoolean(raw.xpSettled, `${path}.xpSettled`),
      },
      path,
    ),
  );
}
