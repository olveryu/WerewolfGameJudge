/**
 * useRoleViewing — the identity-viewing protocol every game runs.
 *
 * The player explicitly chooses whether to reveal the card. A first view is recorded only after
 * the player acknowledges the revealed identity: 「知道了」 is then a room submit key (its look
 * comes from the room's group like every other room key), and the card closes once the record is
 * committed. A seat or deal change closes the card; a record confirmed after such a change leaves
 * the newer card alone.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { toast } from '@/components/AppToaster';
import type { KeySpec } from '@/components/keyPress';
import { commandSubmitKey } from '@/features/room/model/commandSubmitKey';

import type { RevealEntrance } from '../components/identityReveal/IdentityRevealDialog';
import { usePickerLifetime } from '../hooks/usePickerLifetime';

/** The action key 「知道了」 records a view under: busy on itself, held on the room's other keys. */
export const ROLE_VIEWED_ACTION_KEY = 'role.viewed';

export interface RoleViewingOptions {
  /** The seat whose identity is viewed (own or controlled bot seat); null while unseated. */
  readonly effectiveSeat: number | null;
  /**
   * Identity of the deal the card belongs to (game sequence / round id);
   * null while there is nothing to view. Any change closes the card.
   */
  readonly identityKey: string | number | null;
  /** Whether the server already records a view for the effective seat. */
  readonly hasViewed: boolean;
  /**
   * Submits `role.viewed` for the effective seat through the room's submission under `actionKey`
   * (`useReadyRoomSession` `submit`); resolves true only on a committed success. The submission
   * presents its own failure, and the card stays for a retry.
   */
  readonly submitViewed: (actionKey: string) => Promise<boolean>;
}

export interface RoleViewing {
  readonly isOpen: boolean;
  /**
   * Frozen at open: `first` plays the reveal, `review` shows the card at rest. It keeps its value
   * after the card closes, so the closing reveal still knows which entrance it is leaving.
   */
  readonly entrance: RevealEntrance;
  /**
   * 「知道了」: before the view is on record, the room submit key that records it (the card closes
   * on its committed success); once on record, an open key that closes the card.
   */
  readonly acknowledgeKey: KeySpec;
  readonly open: () => void;
}

/** View state of one scope (effective seat + deal); `entrance` is kept across a close. */
interface ViewState {
  readonly scopeKey: string;
  readonly openingRun: number;
  readonly isOpen: boolean;
  readonly entrance: RevealEntrance;
}

export function useRoleViewing({
  effectiveSeat,
  identityKey,
  hasViewed,
  submitViewed,
}: RoleViewingOptions): RoleViewing {
  const scopeKey = `${effectiveSeat ?? '-'}/${identityKey ?? '-'}`;
  const [view, setView] = useState<ViewState>({
    scopeKey,
    openingRun: 0,
    isOpen: false,
    entrance: 'review',
  });
  const nextOpeningRun = useRef(0);
  // A new scope closes the card (adjusting state on a prop change).
  if (view.scopeKey !== scopeKey) {
    setView({ ...view, scopeKey, isOpen: false });
  }
  const isOpen = view.scopeKey === scopeKey && view.isOpen;
  const { isCurrentPicker } = usePickerLifetime(
    isOpen ? JSON.stringify([scopeKey, view.openingRun]) : null,
  );

  const latestScope = useRef(scopeKey);
  useEffect(() => {
    latestScope.current = scopeKey;
  }, [scopeKey]);

  // Closes the card of `scope` only: a record confirmed after the seat or deal changed finds a
  // newer scope in state and leaves that card open (the updater decides, against current state).
  const closeScope = useCallback((scope: string, openingRun: number) => {
    setView((previous) =>
      previous.scopeKey === scope && previous.openingRun === openingRun
        ? { ...previous, isOpen: false }
        : previous,
    );
  }, []);

  const acknowledgeKey: KeySpec = hasViewed
    ? { onClick: () => closeScope(scopeKey, view.openingRun) }
    : {
        submit: commandSubmitKey(ROLE_VIEWED_ACTION_KEY, '查看身份', async (actionKey) => {
          if (!isCurrentPicker()) return;
          if (await submitViewed(actionKey)) closeScope(scopeKey, view.openingRun);
        }),
      };

  const open = useCallback(() => {
    if (effectiveSeat === null) {
      throw new Error('[FAIL-FAST] Role viewing opened without an effective seat');
    }
    if (identityKey === null) {
      throw new Error('[FAIL-FAST] Role viewing opened without a viewable identity');
    }
    // A second tap while the card is open is the same request already being served.
    if (isOpen) return;
    // The view-identity action declared its question and the viewer agreed; an identity that
    // changed while the question was open is not the one they agreed to see.
    if (latestScope.current !== scopeKey) {
      toast.error('身份已变化，请重新查看。');
      return;
    }
    const openingRun = ++nextOpeningRun.current;
    setView((previous) => ({
      ...previous,
      openingRun,
      isOpen: true,
      entrance: hasViewed ? 'review' : 'first',
    }));
  }, [effectiveSeat, hasViewed, identityKey, isOpen, scopeKey]);

  return { isOpen, entrance: view.entrance, acknowledgeKey, open };
}
