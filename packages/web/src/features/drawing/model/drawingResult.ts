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
  readonly author: DrawingPerson;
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
      readonly correct: readonly (DrawingPerson & { readonly bonus: number })[];
      readonly base: number;
      readonly perVote: number;
      readonly picked: readonly DrawingFake[];
      readonly unpicked: number;
    }
);

export interface DrawingStanding extends DrawingPerson {
  readonly rank: number;
  readonly total: number;
  readonly received: DrawingReactionCounts;
  readonly tag?: string;
}
