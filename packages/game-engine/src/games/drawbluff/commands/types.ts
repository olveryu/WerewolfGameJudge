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
  | (DrawbluffPictureCommand & { readonly stage: 'drawing' | 'writing' } & (
        | { readonly type: 'drawbluff.task.ready'; readonly ready: boolean }
        | { readonly type: 'drawbluff.task.skip'; readonly seat: number }
        | { readonly type: 'drawbluff.task.empty' }
      ))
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
  | {
      readonly type: 'drawbluff.drawing.reserve';
      readonly gameSequence: number;
      readonly round: number;
    }
  | ({ readonly type: 'drawbluff.answer.submit'; readonly text: string } & DrawbluffPictureCommand)
  | ({
      readonly type: 'drawbluff.vote.submit';
      readonly optionId: string;
    } & DrawbluffPictureCommand)
  | ({
      readonly type: 'drawbluff.reaction.submit';
      readonly reaction: DrawbluffReaction;
    } & DrawbluffPictureCommand)
  | ({ readonly type: 'drawbluff.picture.advance' } & DrawbluffPictureCommand);

export type DrawbluffInternalCommand =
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
