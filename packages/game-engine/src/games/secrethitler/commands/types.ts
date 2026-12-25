/** Secrethitler commands; actors come from platform authentication. */

import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { StepSubmission } from '../../../platform/steps';
import type { SecrethitlerConfig } from '../state/types';

export type SecrethitlerPublicCommand =
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'secrethitler.config.update'; readonly config: SecrethitlerConfig }
  | { readonly type: 'secrethitler.roles.assign'; readonly gameSequence: number }
  | { readonly type: 'secrethitler.game.begin'; readonly gameSequence: number }
  | { readonly type: 'secrethitler.phase.retrySettle' }
  | {
      readonly type: 'secrethitler.game.restart';
      readonly gameSequence: number;
      readonly wasEnded: boolean;
    }
  | { readonly type: 'secrethitler.bots.markAllBotsViewed'; readonly gameSequence: number }
  | { readonly type: 'secrethitler.bots.markAllBotsGroupConfirmed' }
  | { readonly type: 'secrethitler.audio.ack'; readonly audioBatchId: number }
  | { readonly type: 'secrethitler.role.viewed'; readonly gameSequence: number }
  | {
      readonly type: 'secrethitler.step.submit';
      readonly gameSequence: number;
      readonly submission: StepSubmission;
    }
  | {
      readonly type: 'secrethitler.government.preselect';
      readonly actionId: string;
      readonly chancellorSeatId: number;
    }
  | {
      readonly type: 'secrethitler.government.nominate';
      readonly actionId: string;
      readonly chancellorSeatId: number;
    }
  | {
      readonly type: 'secrethitler.government.castVote';
      readonly actionId: string;
      readonly vote: 'ja' | 'nein';
    }
  | {
      readonly type: 'secrethitler.policy.presidentDiscard';
      readonly actionId: string;
      readonly policy: 'liberal' | 'fascist';
    }
  | (
      | {
          readonly type: 'secrethitler.policy.chancellorResolve';
          readonly actionId: string;
          readonly action: 'enact';
          readonly policy: 'liberal' | 'fascist';
        }
      | {
          readonly type: 'secrethitler.policy.chancellorResolve';
          readonly actionId: string;
          readonly action: 'veto';
        }
    )
  | {
      readonly type: 'secrethitler.policy.vetoRespond';
      readonly actionId: string;
      readonly approve: boolean;
    }
  | {
      readonly type: 'secrethitler.action.investigate';
      readonly actionId: string;
      readonly targetSeatId: number;
    }
  | { readonly type: 'secrethitler.action.acknowledgeInvestigation'; readonly actionId: string }
  | {
      readonly type: 'secrethitler.action.specialElection';
      readonly actionId: string;
      readonly targetSeatId: number;
    }
  | {
      readonly type: 'secrethitler.action.execute';
      readonly actionId: string;
      readonly targetSeatId: number;
    }
  | { readonly type: 'secrethitler.action.acknowledgePolicyPeek'; readonly actionId: string };

/**
 * Worker-originated commands: the skeleton has no worker-originated
 * flow yet, so the partition is empty. The first asynchronous flow
 * (word supply, media, timers) adds its command here, unions it into
 * `SecrethitlerCommand` below, and replaces the `z.never()`
 * internal schema in the Worker module.
 */
export type SecrethitlerInternalCommand = { readonly type: 'secrethitler.phase.settleExpired' };

/**
 * The full command surface the engine decides. While the internal
 * partition is empty this is the public surface alone — unioning
 * `never` in would be a redundant constituent; the first internal
 * command joins by extending this type to
 * `SecrethitlerPublicCommand | SecrethitlerInternalCommand`,
 * and the Worker dispatch typing fails until it does.
 */
export type SecrethitlerCommand = SecrethitlerPublicCommand | SecrethitlerInternalCommand;
