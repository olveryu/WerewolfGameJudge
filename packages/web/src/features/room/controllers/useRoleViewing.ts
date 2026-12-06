/**
 * useRoleViewing — the identity-viewing protocol every game runs.
 *
 * The player explicitly chooses whether to reveal the card. First views are
 * recorded only after the player acknowledges the revealed identity. A seat
 * or deal change closes the card and invalidates pending callbacks.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { toast } from '@/components/AppToaster';
import type { KeyGroup } from '@/components/keyGroup';
import { log } from '@/utils/logger';

import type { RevealEntrance } from '../components/identityReveal/IdentityRevealDialog';

const roleViewingLog = log.extend('RoleViewing');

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
   * The room's key group (`useReadyRoomSession` `commands`): the acknowledgement waits while any
   * room command is in flight. Opening the card submits nothing and never waits.
   */
  readonly commands: KeyGroup;
  /**
   * Submit `role.viewed` for the effective seat; resolves true only on a
   * committed success. Failures are presented by the submission itself
   * (`useReadyRoomSession.submit`). A concurrent command can still win the
   * race after the confirmation is enabled, so the single-flight rejection
   * is handled here and leaves the card available for retry.
   */
  readonly submitViewed: () => Promise<boolean>;
}

export interface RoleViewing {
  readonly isOpen: boolean;
  /** True between submit and server confirmation. */
  readonly isPending: boolean;
  /**
   * Frozen at open: `first` plays the reveal, `review` shows the card at rest. It keeps its value
   * after the card closes, so the closing reveal still knows which entrance it is leaving.
   */
  readonly entrance: RevealEntrance;
  /** Disable acknowledgement while another room command owns the single-flight lock. */
  readonly isConfirmationDisabled: boolean;
  readonly open: () => void;
  readonly close: () => void;
}

/**
 * View state of one scope (effective seat + deal); `run` identifies the in-flight open. `entrance`
 * is the last open's, kept across a close and a scope change until the next open.
 */
interface ViewState {
  readonly scopeKey: string;
  readonly run: number;
  readonly isOpen: boolean;
  readonly entrance: RevealEntrance;
  readonly isPending: boolean;
}

export function useRoleViewing({
  effectiveSeat,
  identityKey,
  hasViewed,
  commands,
  submitViewed,
}: RoleViewingOptions): RoleViewing {
  const isSubmitting = commands.flight.inFlight;
  const scopeKey = `${effectiveSeat ?? '-'}/${identityKey ?? '-'}`;
  const [view, setView] = useState<ViewState>({
    scopeKey,
    run: 0,
    isOpen: false,
    entrance: 'review',
    isPending: false,
  });
  // A new scope closes the card and abandons an in-flight open (adjusting state on a prop change).
  if (view.scopeKey !== scopeKey) {
    setView({ ...view, scopeKey, run: view.run + 1, isOpen: false, isPending: false });
  }
  const current = view.scopeKey === scopeKey ? view : null;
  const isOpen = current?.isOpen ?? false;
  const isPending = current?.isPending ?? false;

  const latestScope = useRef(scopeKey);
  useEffect(() => {
    latestScope.current = scopeKey;
  }, [scopeKey]);

  const close = useCallback(() => {
    if (!isOpen || isPending || isSubmitting) return;
    if (hasViewed) {
      setView((previous) => ({ ...previous, run: previous.run + 1, isOpen: false }));
      return;
    }
    const run = view.run + 1;
    setView((previous) => ({ ...previous, run, isPending: true }));
    void submitViewed().then(
      (confirmed) => {
        setView((previous) =>
          previous.scopeKey !== scopeKey || previous.run !== run
            ? previous
            : { ...previous, isOpen: previous.isOpen && !confirmed, isPending: false },
        );
      },
      (error: unknown) => {
        roleViewingLog.warn('identity acknowledgement blocked by an active room command', {
          error,
          scopeKey,
        });
        toast.error('有操作正在处理中，请稍后确认身份。');
        setView((previous) =>
          previous.scopeKey !== scopeKey || previous.run !== run
            ? previous
            : { ...previous, isPending: false },
        );
      },
    );
  }, [hasViewed, isOpen, isPending, isSubmitting, scopeKey, submitViewed, view.run]);

  const open = useCallback(() => {
    if (effectiveSeat === null) {
      throw new Error('[FAIL-FAST] Role viewing opened without an effective seat');
    }
    if (identityKey === null) {
      throw new Error('[FAIL-FAST] Role viewing opened without a viewable identity');
    }
    // A second tap while the card is open or the confirmation is in flight
    // is the same request already being served; it is not an error.
    if (isOpen || isPending) return;
    // The view-identity action declared its question and the viewer agreed; an identity that
    // changed while the question was open is not the one they agreed to see.
    if (latestScope.current !== scopeKey) {
      toast.error('身份已变化，请重新查看。');
      return;
    }
    setView((previous) => ({
      ...previous,
      isOpen: true,
      entrance: hasViewed ? 'review' : 'first',
    }));
  }, [effectiveSeat, hasViewed, identityKey, isOpen, isPending, scopeKey]);

  return {
    isOpen,
    isPending,
    entrance: view.entrance,
    isConfirmationDisabled: isSubmitting || isPending,
    open,
    close,
  };
}
