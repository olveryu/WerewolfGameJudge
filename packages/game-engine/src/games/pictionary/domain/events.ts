/** Internal Pictionary state-transition events. */

import type { GameEvent } from '../../../platform/engine';
import type { RosterChange } from '../../../platform/room/seating';
import type {
  PictionaryChain,
  PictionaryConfig,
  PictionaryDrawingReservation,
  PictionaryEntry,
  PictionaryGalleryState,
  PictionaryHumanSeat,
  PictionaryParticipant,
  PictionaryPhase,
  PictionaryProfileUpdate,
} from '../state/types';

export type PictionaryEvent =
  | (GameEvent & {
      readonly type: 'pictionary.seats.changed';
      readonly changes: readonly RosterChange<PictionaryHumanSeat>[];
    })
  | (GameEvent & {
      readonly type: 'pictionary.profile.updated';
      readonly seat: number;
      readonly profile: PictionaryProfileUpdate;
    })
  | (GameEvent & {
      readonly type: 'pictionary.config.updated';
      readonly config: PictionaryConfig;
    })
  | (GameEvent & {
      readonly type: 'pictionary.round.started';
      readonly roundId: string;
      readonly participants: readonly PictionaryParticipant[];
      readonly seatOrder: readonly number[];
      readonly stepOffsets: readonly number[];
      readonly chains: readonly PictionaryChain[];
    })
  | (GameEvent & {
      readonly type: 'pictionary.task.readiness.changed';
      readonly seat: number;
      readonly isReady: boolean;
      /** The answering settle countdown this change leaves: armed, kept, or cleared (null). */
      readonly deadlineAt: number | null;
    })
  | (GameEvent & {
      readonly type: 'pictionary.task.submitted';
      readonly chainId: string;
      readonly entry: PictionaryEntry;
      readonly submissionId: string | null;
    })
  | (GameEvent & {
      readonly type: 'pictionary.drawing.reserved';
      readonly reservation: PictionaryDrawingReservation;
    })
  | (GameEvent & {
      readonly type: 'pictionary.phase.changed';
      readonly phase: PictionaryPhase;
      readonly stepIndex: number;
      readonly deadlineAt: number | null;
      readonly gallery: PictionaryGalleryState | null;
    })
  | (GameEvent & { readonly type: 'pictionary.game.returnedToLobby' });
