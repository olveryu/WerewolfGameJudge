/**
 * Decrypto network view: the per-user masked state plus each team's submission flags.
 *
 * The masked state hides an opposing team's clues, answers and tiebreak words until they are
 * public, so a client cannot tell from it whether the other team has already submitted. The
 * view adds exactly that fact — one boolean per team and action, never the content — computed
 * from the authoritative game before masking. Persistence keeps the plain state codec.
 */

import {
  finishObject,
  parseBoolean,
  parseNullable,
  parseObject,
} from '../../../platform/protocol/runtimeDecoder';
import { parseDecryptoState } from './parseState';
import type { DecryptoGame, DecryptoState, DecryptoTeam } from './types';

/** Whether one team has locked each of its round actions in the current round. */
export interface DecryptoTeamSubmission {
  /** The encryptor's three clues. */
  readonly clues: boolean;
  /** The team's decode of its own code. */
  readonly decode: boolean;
  /** The team's interception of the opposing code (never true in round 1). */
  readonly intercept: boolean;
  /** The team's four tiebreak words. */
  readonly tiebreak: boolean;
}

export type DecryptoSubmissions = Readonly<Record<DecryptoTeam, DecryptoTeamSubmission>>;

export interface DecryptoView extends DecryptoState {
  /** Null outside play (lobby, team setup, word preparation). */
  readonly submissions: DecryptoSubmissions | null;
}

function teamSubmission(game: DecryptoGame, team: DecryptoTeam): DecryptoTeamSubmission {
  return {
    clues: game.clues[team] !== null,
    decode: game.decoded[team] !== null,
    intercept: game.intercepted[team] !== null,
    tiebreak: game.tiebreakGuesses[team] !== null,
  };
}

/** Reads the submission flags from authoritative (unmasked) state. */
export function getDecryptoSubmissions(state: DecryptoState): DecryptoSubmissions | null {
  if (state.phase.kind !== 'playing' && state.phase.kind !== 'ended') return null;
  const game = state.phase.game;
  return { blue: teamSubmission(game, 'blue'), purple: teamSubmission(game, 'purple') };
}

function parseTeamSubmission(value: unknown, path: string): DecryptoTeamSubmission {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      clues: parseBoolean(raw.clues, `${path}.clues`),
      decode: parseBoolean(raw.decode, `${path}.decode`),
      intercept: parseBoolean(raw.intercept, `${path}.intercept`),
      tiebreak: parseBoolean(raw.tiebreak, `${path}.tiebreak`),
    },
    path,
  );
}

function parseSubmissions(value: unknown, path: string): DecryptoSubmissions {
  const raw = parseObject(value, path);
  return finishObject(
    raw,
    {
      blue: parseTeamSubmission(raw.blue, `${path}.blue`),
      purple: parseTeamSubmission(raw.purple, `${path}.purple`),
    },
    path,
  );
}

/** Restores a network view; the state part keeps the strict state parser. */
export function parseDecryptoView(value: unknown): DecryptoView {
  const path = 'DecryptoView';
  const { submissions, ...state } = parseObject(value, path);
  if (submissions === undefined) throw new Error(`${path}.submissions is missing`);
  return {
    ...parseDecryptoState(state),
    submissions: parseNullable(submissions, `${path}.submissions`, parseSubmissions),
  };
}
