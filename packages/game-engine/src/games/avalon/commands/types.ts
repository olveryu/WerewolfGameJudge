/** Avalon commands; actors come from platform authentication. Command names match §6.1 verbatim. */

import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { StepSubmission } from '../../../platform/steps';
import type { AvalonBallot, AvalonConfig, AvalonPlay } from '../state/types';

export type AvalonPublicCommand =
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'avalon.config.update'; readonly config: AvalonConfig }
  | { readonly type: 'avalon.roles.assign'; readonly gameSequence: number }
  | { readonly type: 'avalon.game.begin'; readonly gameSequence: number }
  | {
      readonly type: 'avalon.game.restart';
      readonly gameSequence: number;
      readonly wasEnded: boolean;
    }
  | { readonly type: 'avalon.role.viewed'; readonly gameSequence: number }
  | { readonly type: 'avalon.bots.markAllBotsViewed'; readonly gameSequence: number }
  | { readonly type: 'avalon.bots.markAllBotsGroupConfirmed' }
  | {
      readonly type: 'avalon.step.submit';
      readonly gameSequence: number;
      readonly submission: StepSubmission;
    }
  | { readonly type: 'avalon.audio.ack'; readonly audioBatchId: number }
  | {
      readonly type: 'avalon.team.preselect';
      readonly actionId: string;
      readonly seats: readonly number[];
    }
  | {
      readonly type: 'avalon.team.propose';
      readonly actionId: string;
      readonly seats: readonly number[];
    }
  | { readonly type: 'avalon.team.vote'; readonly actionId: string; readonly vote: AvalonBallot }
  | { readonly type: 'avalon.quest.play'; readonly actionId: string; readonly play: AvalonPlay }
  | { readonly type: 'avalon.phase.retrySettle' }
  | { readonly type: 'avalon.lady.check'; readonly actionId: string; readonly seat: number }
  | { readonly type: 'avalon.lady.acknowledge'; readonly actionId: string }
  | { readonly type: 'avalon.assassin.accuse'; readonly actionId: string; readonly seat: number }
  | {
      readonly type: 'avalon.assassin.earlyStrike';
      readonly actionId: string;
      readonly seat: number;
    };

/**
 * Worker-originated settle command: the room runtime fires the armed
 * reveal countdown through a scheduled `avalon.settle.due` effect, and
 * the effect handler dispatches this as the system actor. It is the
 * only expiry channel: there is no public expire command (D3,
 * 2026-11-05 — the client acceleration channel was deleted).
 */
export type AvalonInternalCommand = { readonly type: 'avalon.phase.settleExpired' };

export type AvalonCommand = AvalonPublicCommand | AvalonInternalCommand;
