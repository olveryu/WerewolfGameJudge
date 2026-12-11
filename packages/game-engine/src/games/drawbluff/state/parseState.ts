/** Strict Drawbluff persistence and transport codec. */

import {
  failDecode,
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
  DRAWBLUFF_GAME_TYPE,
  DRAWBLUFF_PHASES,
  type DrawbluffConfig,
  type DrawbluffPhase,
  type DrawbluffState,
  isValidDrawbluffConfig,
} from './types';

/** Parses only the supported lobby settings. */
export function parseDrawbluffConfig(value: unknown, path = 'DrawbluffConfig'): DrawbluffConfig {
  const raw = parseObject(value, path);
  const config: DrawbluffConfig = finishObject(
    raw,
    {
      numberOfPlayers: parseInteger(raw.numberOfPlayers, `${path}.numberOfPlayers`),
      rounds: parseInteger(raw.rounds, `${path}.rounds`),
    },
    path,
  );
  if (!isValidDrawbluffConfig(config)) failDecode(path, 'a supported configuration');
  return config;
}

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
        config: parseDrawbluffConfig(raw.config, `${path}.config`),
        roster: parseRoomRoster(raw.roster, `${path}.roster`),
        gameSequence: parseInteger(raw.gameSequence, `${path}.gameSequence`),
        xpSettled: parseBoolean(raw.xpSettled, `${path}.xpSettled`),
        match: raw.match === null ? null : parseDrawbluffMatch(raw.match),
      },
      path,
    ),
  );
}
