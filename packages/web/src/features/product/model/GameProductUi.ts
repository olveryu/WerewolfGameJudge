/** Product UI contracts implemented by concrete game modules. */
import type { RoleRevealEffectId } from '@game-judge/game-engine/product/rewards';

import type { IoniconName } from '@/components/icons/IonIcon';

export type RevealEffectSelectionId = RoleRevealEffectId | 'none' | 'random';

/** The seat pet a reward id brings, or the `none` / `random` choice. */
export interface PetPresentation {
  readonly id: RevealEffectSelectionId;
  /** The pet's name; `none` and `random` carry their choice name. */
  readonly label: string;
  readonly icon: IoniconName;
  readonly description: string;
}

/** What one game contributes; `null` means the id is not this game's. */
export interface GameProductUiContribution {
  getAvatarDisplayName(avatarId: string): string | null;
  getPetPresentation(effectId: string): PetPresentation | null;
}
