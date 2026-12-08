/** Strict Undercover persistence/network decoder; unknown input never crosses this boundary. */

import { isWellFormedCatalogName } from '../../../platform/protocol/catalogIds';
import { UNDERCOVER_GAME_TYPE } from '../../../platform/protocol/gameTypes';
import {
  failDecode,
  finishObject,
  parseArray,
  parseBoolean,
  parseInteger,
  parseNonEmptyString,
  parseObject,
  parseSeat,
} from '../../../platform/protocol/runtimeDecoder';
import { parseRoomRoster } from '../../../platform/room/roster';
import { type WordCategoryId, wordCategoryIdSchema } from '../../../product/wordSupply/categoryId';
import type { UndercoverRole } from '../domain/rules';
import { normalizeUndercoverState } from './normalize';
import {
  type UndercoverConfig,
  type UndercoverPendingRound,
  type UndercoverRound,
  type UndercoverState,
  type UndercoverWordPair,
} from './types';

function parseRole(value: unknown, path: string): UndercoverRole {
  if (value !== 'civilian' && value !== 'undercover' && value !== 'blank')
    return failDecode(path, 'an Undercover role');
  return value;
}

function parseCategory(value: unknown, path: string): WordCategoryId {
  const result = wordCategoryIdSchema.safeParse(value);
  return result.success ? result.data : failDecode(path, 'a word category id');
}

function parseCategoryName(value: unknown, path: string): string {
  const name = parseNonEmptyString(value, path);
  return isWellFormedCatalogName(name) ? name : failDecode(path, 'a word category name');
}

function parseConfig(value: unknown, path: string): UndercoverConfig {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      numberOfPlayers: parseInteger(raw.numberOfPlayers, `${path}.numberOfPlayers`),
      hasBlank: parseBoolean(raw.hasBlank, `${path}.hasBlank`),
      category: raw.category === 'all' ? 'all' : parseCategory(raw.category, `${path}.category`),
    },
    path,
  );
}

function parseWordPair(value: unknown, path: string): UndercoverWordPair {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      id: parseNonEmptyString(raw.id, `${path}.id`),
      wordA: parseNonEmptyString(raw.wordA, `${path}.wordA`),
      wordB: parseNonEmptyString(raw.wordB, `${path}.wordB`),
      category: parseCategory(raw.category, `${path}.category`),
      categoryName: parseCategoryName(raw.categoryName, `${path}.categoryName`),
    },
    path,
  );
}

function parsePendingRound(value: unknown, path: string): UndercoverPendingRound {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      roundId: parseNonEmptyString(raw.roundId, `${path}.roundId`),
      requestedAt: parseInteger(raw.requestedAt, `${path}.requestedAt`),
      shouldAllowRepeated: parseBoolean(raw.shouldAllowRepeated, `${path}.shouldAllowRepeated`),
    },
    path,
  );
}

function parseRound(value: unknown, path: string): UndercoverRound {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      roundId: parseNonEmptyString(raw.roundId, `${path}.roundId`),
      wordPair: parseWordPair(raw.wordPair, `${path}.wordPair`),
      civilianWord: parseNonEmptyString(raw.civilianWord, `${path}.civilianWord`),
      undercoverWord: parseNonEmptyString(raw.undercoverWord, `${path}.undercoverWord`),
      roles: parseArray(raw.roles, `${path}.roles`, parseRole),
      speakingStartSeat: parseSeat(raw.speakingStartSeat, `${path}.speakingStartSeat`),
      confirmedSeats: parseArray(raw.confirmedSeats, `${path}.confirmedSeats`, parseSeat),
      revelations: parseArray(raw.revelations, `${path}.revelations`, (value, entryPath) => {
        const entry = parseObject(value, entryPath);
        return finishObject(
          entry,
          {
            seat: parseSeat(entry.seat, `${entryPath}.seat`),
            role: parseRole(entry.role, `${entryPath}.role`),
            revealedAt: parseInteger(entry.revealedAt, `${entryPath}.revealedAt`),
          },
          entryPath,
        );
      }),
    },
    path,
  );
}

/** Decodes the complete Undercover state at persistence and transport boundaries. */
export function parseUndercoverState(value: unknown): UndercoverState {
  const path = 'UndercoverState';
  const raw = parseObject(value, path);
  if (raw.gameType !== UNDERCOVER_GAME_TYPE)
    return failDecode(`${path}.gameType`, UNDERCOVER_GAME_TYPE);
  const base = {
    gameType: raw.gameType,
    roomCode: parseNonEmptyString(raw.roomCode, `${path}.roomCode`),
    hostUserId: parseNonEmptyString(raw.hostUserId, `${path}.hostUserId`),
    config: parseConfig(raw.config, `${path}.config`),
    roster: parseRoomRoster(raw.roster, `${path}.roster`),
    usedWordPairIds: parseArray(
      raw.usedWordPairIds,
      `${path}.usedWordPairIds`,
      parseNonEmptyString,
    ),
  } as const;
  let state: UndercoverState;
  switch (raw.phase) {
    case 'lobby':
      if (raw.round !== null) return failDecode(`${path}.round`, 'null');
      state = { ...base, phase: 'lobby', round: null };
      break;
    case 'preparing':
    case 'preparationFailed': {
      if (raw.round !== null) return failDecode(`${path}.round`, 'null');
      const pendingRound = parsePendingRound(raw.pendingRound, `${path}.pendingRound`);
      if (raw.phase === 'preparing')
        state = { ...base, phase: 'preparing', round: null, pendingRound };
      else {
        if (
          raw.failureCode !== 'selectionFailed' &&
          raw.failureCode !== 'inventoryEmpty' &&
          raw.failureCode !== 'inventoryExhausted'
        )
          return failDecode(`${path}.failureCode`, 'a preparation failure code');
        state = {
          ...base,
          phase: 'preparationFailed',
          round: null,
          pendingRound,
          failureCode: raw.failureCode,
        };
      }
      break;
    }
    case 'viewing':
    case 'ongoing':
      state = { ...base, phase: raw.phase, round: parseRound(raw.round, `${path}.round`) };
      break;
    case 'ended':
      state = {
        ...base,
        phase: 'ended',
        round: parseRound(raw.round, `${path}.round`),
        winner: parseRole(raw.winner, `${path}.winner`),
      };
      break;
    default:
      return failDecode(`${path}.phase`, 'an Undercover phase');
  }
  return normalizeUndercoverState(finishObject(raw, state, path));
}
