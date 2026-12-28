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
  /** Distinguish roles on a neutral identity row without implying a faction. */
  readonly tone?: BadgeTone;
}

/** One named public group, either a faction or the full identity lineup. */
export interface BoardInfoSection<Id extends string = string> {
  readonly title: string;
  readonly items: readonly RoleDisplayItem<Id>[];
  readonly tone: BadgeTone;
}
