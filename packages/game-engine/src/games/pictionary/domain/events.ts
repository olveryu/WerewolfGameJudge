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
  | { readonly type: 'pictionary.words.requested'; readonly roundId: string }
  | { readonly type: 'pictionary.words.unavailable' }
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
      readonly promptWords: readonly string[];
      readonly roundId: string;
      readonly participants: readonly PictionaryParticipant[];
      readonly seatOrder: readonly number[];
      readonly stepOffsets: readonly number[];
      readonly chains: readonly PictionaryChain[];
      readonly deadlineAt: number | null;
    })
  | (GameEvent & {
      readonly type: 'pictionary.task.readiness.changed';
      readonly seat: number;
      readonly isReady: boolean;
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
