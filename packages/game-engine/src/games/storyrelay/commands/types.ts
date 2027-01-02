/** Story Relay commands bind tasks to a round and step; actors come from platform authentication. */

import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RelayWordCommand } from '../../../platform/room/relay/words';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { StoryRelayConfig } from '../state/types';

export interface StoryRelayTaskIdentity {
  readonly roundId: string;
  readonly stepIndex: number;
  readonly chainId: string;
}

type RevisionCommand = { readonly phaseRevision: number } & {
  readonly type:
    | 'storyrelay.game.restart'
    | 'storyrelay.phase.retrySettle'
    | 'storyrelay.gallery.pause'
    | 'storyrelay.gallery.resume'
    | 'storyrelay.gallery.advance'
    | 'storyrelay.gallery.rewind'
    | 'storyrelay.gallery.finish';
};

export type StoryRelayPublicCommand =
  | {
      readonly type: 'storyrelay.task.ready';
      readonly roundId: string;
      readonly stepIndex: number;
      readonly ready: boolean;
    }
  | {
      readonly type: 'storyrelay.task.skip';
      readonly roundId: string;
      readonly stepIndex: number;
      readonly seat: number;
    }
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'storyrelay.config.update'; readonly config: StoryRelayConfig }
  | { readonly type: 'storyrelay.game.begin' }
  | (StoryRelayTaskIdentity & {
      readonly type: 'storyrelay.text.submit';
      readonly text: string;
      readonly prompt?: string;
    })
  | (StoryRelayTaskIdentity & { readonly type: 'storyrelay.task.empty.submit' })
  | RevisionCommand;

/**
 * Worker-originated settle command: the room runtime fires the armed
 * stage deadline through a scheduled `storyrelay.settle.due` effect,
 * and the effect handler dispatches this as the system actor. It is
 * the only expiry channel: there is no public expire command (D3,
 * 2026-11-05 — the client acceleration channel was deleted).
 */
export type StoryRelayInternalCommand =
  RelayWordCommand<'storyrelay'> | { readonly type: 'storyrelay.phase.settleExpired' };

export type StoryRelayCommand = StoryRelayPublicCommand | StoryRelayInternalCommand;
