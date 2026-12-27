/**
 * Shared data shape of the board info card: games build their sections in their room assembly
 * and `BoardInfoContent` renders them.
 */

import type { BadgeTone } from '@/components/Badge';

/** One role entry of a board section. */
export interface RoleDisplayItem<Id extends string = string> {
  readonly roleId: Id;
  readonly displayName: string;
  readonly count: number;
}

/** One faction group of the board (e.g. 狼人), drawn in its badge tone. */
export interface FactionBoardSection<Id extends string = string> {
  readonly kind?: 'faction';
  readonly title: string;
  readonly items: readonly RoleDisplayItem<Id>[];
  readonly tone: BadgeTone;
}

/** A role can be the group itself, with no separate faction name. */
export type BoardInfoSection<Id extends string = string> =
  | FactionBoardSection<Id>
  | {
      readonly kind: 'role';
      readonly items: readonly [RoleDisplayItem<Id>];
      readonly tone: BadgeTone;
    };
