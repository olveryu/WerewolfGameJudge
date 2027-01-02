import type { RoomRankingAvatar } from '@/features/room/model/rankingAvatar';

import type { DrawingReactionCounts } from './drawingReactions';

export interface DrawingPerson {
  readonly seat: number;
  readonly displayName: string;
  readonly avatar: RoomRankingAvatar;
}

export interface DrawingFake {
  readonly id: string;
  readonly text: string;
  readonly authors: readonly DrawingPerson[];
  readonly fooled: readonly DrawingPerson[];
  readonly points: number;
}

export type DrawingResult = {
  readonly word: string;
  readonly artistPoints: number;
} & (
  | {
      readonly kind: 'order';
      readonly correct: readonly (DrawingPerson & { readonly points: number })[];
      readonly zeroed: string | null;
    }
  | {
      readonly kind: 'ballot';
      readonly correct: readonly (DrawingPerson & {
        readonly bonus: number;
        readonly direct: number;
      })[];
      readonly base: number;
      readonly perVote: number;
      readonly picked: readonly DrawingFake[];
      readonly unpicked: readonly Pick<DrawingFake, 'id' | 'text' | 'authors'>[];
    }
);

export interface DrawingStanding extends DrawingPerson {
  readonly rank: number;
  readonly total: number;
  readonly received: DrawingReactionCounts;
  readonly tag?: string;
}
