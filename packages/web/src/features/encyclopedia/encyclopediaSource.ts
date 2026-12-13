/**
 * Encyclopedia data-source contract: the shared encyclopedia only knows these shapes, and each
 * game adapts its own role data (engine specs, client meta) into them.
 *
 * `tags` and `tagCatalog` are optional: without a `tagCatalog` the encyclopedia shows no ability
 * filter and an entry's introduction has no 能力 row.
 */
import type { RolePortraitImage } from '@/components/RolePortrait';
import type { RevealAssetImage } from '@/features/room/components/identityReveal/revealAssets';
import type { DescriptionField } from '@/features/room/model/DescriptionField';

/** Faction palette key; `Encyclopedia.css` maps it to the color and its tints. */
export type EncyclopediaFactionColorKey = 'wolf' | 'god' | 'villager' | 'third';

/** Tag palette key; `Encyclopedia.css` maps it to the color and its chip tint. */
export type EncyclopediaTagColorKey =
  | EncyclopediaFactionColorKey
  | 'info'
  | 'success'
  | 'error'
  | 'warning'
  | 'primaryLight'
  | 'textSecondary'
  | 'textMuted';

/** One ability tag, translated by the game binding from its own tag system. */
export interface EncyclopediaRoleTag {
  readonly key: string;
  readonly label: string;
  readonly colorKey: EncyclopediaTagColorKey;
}

/** Faction group: order and headers of the "all" view, and the faction filter options. */
export interface EncyclopediaFactionGroup {
  readonly key: string;
  readonly label: string;
}

/** One role entry; the binding prepares every display field up front. */
export interface EncyclopediaRoleEntry {
  readonly id: string;
  readonly displayName: string;
  /** The introduction's 英文名 row, for a game that names its roles in English too. */
  readonly subtitle?: string;
  /** Faction group key (one of `factionGroups`). */
  readonly factionKey: string;
  /** The introduction's 阵营 row. */
  readonly factionLabel: string;
  readonly factionColorKey: EncyclopediaFactionColorKey;
  /** Search haystack (names, aliases, full description). */
  readonly searchText: string;
  readonly structuredFields: readonly DescriptionField[];
  readonly tags?: readonly EncyclopediaRoleTag[];
  /** List card art: every role in an encyclopedia has its art. */
  readonly listPortrait: RolePortraitImage;
  /** The introduction's card art. */
  readonly detailPortrait: RolePortraitImage;
  /** The introduction's card scene (the identity card's, by the role's faction). */
  readonly revealBackground: RevealAssetImage;
}

/** One game's complete encyclopedia data source. */
export interface EncyclopediaRoleSource {
  readonly roles: readonly EncyclopediaRoleEntry[];
  readonly factionGroups: readonly EncyclopediaFactionGroup[];
  /** Ability tag catalog for the filter; absent means this game has no tag filter. */
  readonly tagCatalog?: readonly EncyclopediaRoleTag[];
}
