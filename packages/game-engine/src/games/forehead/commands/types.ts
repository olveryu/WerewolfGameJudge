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

/** Host only: deal from these packs. They become the room's choice in the same step. */
export type ForeheadBeginCommand = GameScope<'lobby'> & {
  readonly type: 'forehead.game.begin';
  readonly themes: ForeheadConfig['themes'];
};

/** What ends the acting seat's own turn: a guess, or leaving the card for this turn. */
export type ForeheadTurnCommand =
  | (TurnScope & { readonly type: 'forehead.turn.guess'; readonly cardId: string })
  | (TurnScope & { readonly type: 'forehead.turn.pass' });

/** Host only: end the acting seat's turn, keeping what it already cost. */
export type ForeheadSkipCommand = TurnScope & { readonly type: 'forehead.turn.skip' };

/** The acting account's own seat (or the controlled test seat) stops guessing. */
export type ForeheadSurrenderCommand = GameScope<'playing'> & {
  readonly type: 'forehead.player.surrender';
  readonly seat: number;
};

/** Host only: clear a seat during or after a game. */
export type ForeheadRemoveCommand = GameScope<'playing' | 'ended'> & {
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
  | ForeheadSurrenderCommand
  | ForeheadRemoveCommand
  | ForeheadRestartCommand;

/** The game has no worker-originated flow: no timer, no word supply, no media. */
export type ForeheadInternalCommand = never;

export type ForeheadCommand = ForeheadPublicCommand;
