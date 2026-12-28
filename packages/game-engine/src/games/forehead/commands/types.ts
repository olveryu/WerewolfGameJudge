/** Forehead commands; actors come from platform authentication. */

import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { ForeheadConfig } from '../state/types';

/** The game a command was meant for: a reset or a later game makes it stale. */
interface GameScope<TPhase extends 'lobby' | 'playing' | 'ended'> {
  readonly gameSequence: number;
  readonly expectedPhase: TPhase;
}

/** The turn a command was meant for; `seat` is the seat the client believes is acting. */
interface TurnScope {
  readonly gameSequence: number;
  readonly turnSequence: number;
  readonly seat: number;
}

export type ForeheadConfigCommand = GameScope<'lobby'> & {
  readonly type: 'forehead.config.update';
  readonly config: ForeheadConfig;
};

/** Host only: deal from the room's packs. */
export type ForeheadBeginCommand = GameScope<'lobby'> & {
  readonly type: 'forehead.game.begin';
  readonly expectedThemes: ForeheadConfig['themes'];
};

/**
 * The acting seat's own turn, one answer a step: first whether it asked its question (asking
 * costs), then a guess or leaving the card for this turn. Either answer to the second ends the turn.
 */
export type ForeheadTurnCommand =
  | (TurnScope & { readonly type: 'forehead.turn.ask'; readonly asked: boolean })
  | (TurnScope & { readonly type: 'forehead.turn.guess'; readonly cardId: string })
  | (TurnScope & { readonly type: 'forehead.turn.pass' });

/** Host only: end the acting seat's turn, keeping what it already cost. */
export type ForeheadSkipCommand = TurnScope & { readonly type: 'forehead.turn.skip' };

/**
 * The acting account's own seat (or the controlled test seat) replaces the cards it crossed out.
 * The whole list every time, so a repeat settles on the same marks. When two devices of one player
 * change them at once, the list that arrives last stands.
 */
export type ForeheadMarksCommand = GameScope<'playing'> & {
  readonly type: 'forehead.marks.set';
  readonly seat: number;
  readonly excludedIds: readonly string[];
};

/** Host only: take a seat out of the running game. The lobby clears seats with the room's kick. */
export type ForeheadRemoveCommand = GameScope<'playing'> & {
  readonly type: 'forehead.player.remove';
  readonly seat: number;
  /** The occupant the host confirmed; null for a test seat. */
  readonly expectedUserId: string | null;
};

export type ForeheadRestartCommand = GameScope<'playing' | 'ended'> & {
  readonly type: 'forehead.game.restart';
};

export type ForeheadPublicCommand =
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | ForeheadConfigCommand
  | ForeheadBeginCommand
  | ForeheadTurnCommand
  | ForeheadSkipCommand
  | ForeheadMarksCommand
  | ForeheadRemoveCommand
  | ForeheadRestartCommand;

/** The game has no worker-originated flow: no timer, no word supply, no media. */
export type ForeheadInternalCommand = never;

export type ForeheadCommand = ForeheadPublicCommand;
