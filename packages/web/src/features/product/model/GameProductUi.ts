/** Product UI contracts implemented by concrete game modules. */
import type { RoleRevealEffectId } from '@game-judge/game-engine/product/rewards';

import type { IoniconName } from '@/components/icons/IonIcon';

export type RevealEffectSelectionId = RoleRevealEffectId | 'none' | 'random';

export interface RevealEffectPresentation {
  readonly id: RevealEffectSelectionId;
  readonly label: string;
  readonly icon: IoniconName;
  readonly shortDescription: string;
  /** The seat companion an equipped effect brings; `none` and `random` have none. */
  readonly petName: string | null;
}

/** What one game contributes; `null` means the id is not this game's. */
export interface GameProductUiContribution {
  getAvatarDisplayName(avatarId: string): string | null;
  getRevealEffectPresentation(effectId: string): RevealEffectPresentation | null;
}
