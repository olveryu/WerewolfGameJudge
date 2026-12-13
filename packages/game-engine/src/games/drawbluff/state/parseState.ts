/** Strict Drawbluff persistence and transport codec. */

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
import { parseDrawbluffMatch } from './matchCodec';
import { normalizeDrawbluffState } from './normalize';
import {
  DRAWBLUFF_CONFIG_SCHEMA,
  DRAWBLUFF_GAME_TYPE,
  DRAWBLUFF_PHASES,
  type DrawbluffPhase,
  type DrawbluffState,
} from './types';

export function parseDrawbluffPhase(value: unknown, path: string): DrawbluffPhase {
  const raw = parseObject(value, path);
  const kind = parseChoice(raw.kind, `${path}.kind`, DRAWBLUFF_PHASES);
  switch (kind) {
    case 'lobby':
      return finishObject(raw, { kind: 'lobby' as const }, path);
    case 'playing':
      return finishObject(raw, { kind: 'playing' as const }, path);
    case 'ended':
      return finishObject(raw, { kind: 'ended' as const }, path);
  }
}

/** Restores the complete authoritative state and rejects unknown or malformed fields. */
export function parseDrawbluffState(value: unknown): DrawbluffState {
  const path = 'DrawbluffState';
  const raw = parseObject(value, path);
  return normalizeDrawbluffState(
    finishObject(
      raw,
      {
        gameType: parseChoice(raw.gameType, `${path}.gameType`, [DRAWBLUFF_GAME_TYPE]),
        roomCode: parseNonEmptyString(raw.roomCode, `${path}.roomCode`),
        hostUserId: parseNonEmptyString(raw.hostUserId, `${path}.hostUserId`),
        phase: parseDrawbluffPhase(raw.phase, `${path}.phase`),
        phaseRevision: parseInteger(raw.phaseRevision, `${path}.phaseRevision`),
        config: parseConfig(DRAWBLUFF_CONFIG_SCHEMA, raw.config, `${path}.config`),
        roster: parseRoomRoster(raw.roster, `${path}.roster`),
        gameSequence: parseInteger(raw.gameSequence, `${path}.gameSequence`),
        xpSettled: parseBoolean(raw.xpSettled, `${path}.xpSettled`),
        match: raw.match === null ? null : parseDrawbluffMatch(raw.match),
      },
      path,
    ),
  );
}
