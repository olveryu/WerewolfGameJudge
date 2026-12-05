/** Builds the shared room header model from header primitives. */

import type { KeyPress } from '@/components/keyPress';
import { countUnopenedPacks, type PackBalances } from '@/features/gacha/model/unopenedPacks';

import type { RoomHeaderModel } from './RoomShellModel';

export interface BuildRoomHeaderModelInput {
  /**
   * The leave-room key: a plain handler when leaving only navigates (the key is always idle), or
   * the room key (`commandKeyPress`) when leaving submits a room command.
   */
  readonly onBack: (() => void) | KeyPress;
  readonly onTitlePress: () => void;
  readonly onTitleLongPress: () => void;
  readonly user: { readonly id: string; readonly avatarUrl?: string | null } | null;
  /** The gacha balances the header surfaces as a single unopened-pack count. */
  readonly gachaStatus: PackBalances | null | undefined;
  readonly onUserActionPress: () => void;
}

/**
 * The one header assembly: title handlers pass through, and the user
 * action carries the summed unopened-pack count (null while the balance
 * is unknown). Six games previously inlined this block verbatim in
 * their shell literals; one factory takes the precomputed count.
 */
export function buildRoomHeaderModel(input: BuildRoomHeaderModelInput): RoomHeaderModel {
  return {
    back:
      typeof input.onBack === 'function'
        ? { loading: false, disabled: false, onClick: input.onBack }
        : input.onBack,
    onTitlePress: input.onTitlePress,
    onTitleLongPress: input.onTitleLongPress,
    userAction: {
      user: input.user,
      packCount: input.gachaStatus ? countUnopenedPacks(input.gachaStatus) : null,
      onPress: input.onUserActionPress,
    },
  };
}
