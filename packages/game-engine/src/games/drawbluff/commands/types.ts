/** Drawbluff commands; actors come from platform authentication. */

import type {
  RoomProfileUpdateCommand,
  RoomSeatCommand,
} from '../../../platform/protocol/commands';
import type { RoomProfileUpdate, RoomSeatProfile } from '../../../platform/room/roster';
import type { DrawbluffMedia, DrawbluffReaction } from '../domain/match';
import type { DrawbluffConfig } from '../state/types';

interface DrawbluffPictureCommand {
  readonly gameSequence: number;
  readonly round: number;
  readonly pictureIndex: number;
}

export type DrawbluffPublicCommand =
  | RoomSeatCommand<RoomSeatProfile>
  | RoomProfileUpdateCommand<RoomProfileUpdate>
  | { readonly type: 'drawbluff.config.update'; readonly config: DrawbluffConfig }
  | { readonly type: 'drawbluff.game.begin' }
  | {
      readonly type: 'drawbluff.game.restart';
      readonly gameSequence: number;
      readonly wasEnded: boolean;
    }
  | {
      readonly type: 'drawbluff.word.choose';
      readonly gameSequence: number;
      readonly round: number;
      readonly word: string;
    }
  /** 「完成编辑 / 继续编辑」 on this seat's artwork; the drawing itself stays on the device. */
  | {
      readonly type: 'drawbluff.drawing.ready.set';
      readonly gameSequence: number;
      readonly round: number;
      readonly isReady: boolean;
    }
  | {
      readonly type: 'drawbluff.drawing.reserve';
      readonly gameSequence: number;
      readonly round: number;
    }
  /** 「完成编辑」 sends the fake answer (checked then); 「继续编辑」 withdraws it. */
  | ({
      readonly type: 'drawbluff.answer.ready.set';
    } & ({ readonly isReady: true; readonly text: string } | { readonly isReady: false }) &
      DrawbluffPictureCommand)
  | ({
      readonly type: 'drawbluff.vote.submit';
      readonly optionId: string;
    } & DrawbluffPictureCommand)
  | ({
      readonly type: 'drawbluff.reaction.submit';
      readonly reaction: DrawbluffReaction;
    } & DrawbluffPictureCommand)
  | ({ readonly type: 'drawbluff.picture.advance' } & DrawbluffPictureCommand)
  /** Host self-rescue: re-drives an overdue settle countdown (see `phaseDeadline.ts`). */
  | { readonly type: 'drawbluff.phase.retrySettle' };

export type DrawbluffInternalCommand =
  /**
   * The scheduled `drawbluff.settle.due` delivery: collects the drawings, shuffles the answers
   * into choices, or reveals the votes, by stage.
   */
  | { readonly type: 'drawbluff.phase.settleExpired' }
  | {
      readonly type: 'drawbluff.words.failed';
      readonly gameSequence: number;
      readonly round: number;
      readonly reason: 'inventory' | 'failure';
    }
  | {
      readonly type: 'drawbluff.words.dealt';
      readonly gameSequence: number;
      readonly round: number;
      readonly prompts: readonly string[];
    }
  | {
      readonly type: 'drawbluff.drawing.committed';
      readonly gameSequence: number;
      readonly round: number;
      readonly seat: number;
      readonly media: DrawbluffMedia;
    };

export type DrawbluffCommand = DrawbluffPublicCommand | DrawbluffInternalCommand;
