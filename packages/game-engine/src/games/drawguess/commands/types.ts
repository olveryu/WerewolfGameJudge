/** DrawGuess commands; actors come from platform authentication. */
import type { DrawingReplayReference } from '../../../platform/drawing/replay';
import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type {
  DrawGuessConfig,
  DrawGuessReaction,
  DrawGuessStroke,
  DrawGuessWordChoice,
} from '../state/types';

type PhaseRevisionCommand = { readonly phaseRevision: number; readonly turnIndex: number } & {
  readonly type:
    | 'drawguess.word.choose'
    | 'drawguess.stroke.add'
    | 'drawguess.stroke.undo'
    | 'drawguess.stroke.clear'
    | 'drawguess.guess.submit'
    | 'drawguess.reaction.send';
};

export type DrawGuessPublicCommand =
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'drawguess.config.update'; readonly config: DrawGuessConfig }
  | { readonly type: 'drawguess.game.begin' }
  | {
      readonly type: 'drawguess.game.restart';
      readonly gameSequence: number;
      readonly expectedPhase: 'playing' | 'ended';
    }
  | { readonly type: 'drawguess.phase.retrySettle' }
  | { readonly type: 'drawguess.drawing.reserve' }
  | (PhaseRevisionCommand & {
      readonly type: 'drawguess.word.choose';
      readonly word: string;
    })
  | (PhaseRevisionCommand & {
      readonly type: 'drawguess.stroke.add';
      readonly stroke: DrawGuessStroke;
    })
  | (PhaseRevisionCommand & {
      readonly type: 'drawguess.stroke.undo' | 'drawguess.stroke.clear';
    })
  | (PhaseRevisionCommand & {
      readonly type: 'drawguess.guess.submit';
      readonly text: string;
    })
  | (PhaseRevisionCommand & {
      readonly type: 'drawguess.reaction.send';
      readonly reaction: DrawGuessReaction;
    });

/** Server-originated commands: word dealing (D1), media commit (R2), and scheduled phase settlement. */
export type DrawGuessInternalCommand =
  | { readonly type: 'drawguess.hint.reveal' }
  | {
      readonly type: 'drawguess.words.dealt';
      /** Pins the word delivery to the game that requested it. */
      readonly gameSequence: number;
      readonly turnIndex: number;
      readonly choices: readonly DrawGuessWordChoice[];
    }
  | {
      readonly type: 'drawguess.drawing.committed';
      readonly turnIndex: number;
      readonly submissionId: string;
      readonly objectKey: string;
      readonly byteLength: number;
      readonly sha256: string;
      readonly replay?: DrawingReplayReference | null | undefined;
    }
  | { readonly type: 'drawguess.phase.settleExpired' };

export type DrawGuessCommand = DrawGuessPublicCommand | DrawGuessInternalCommand;
