/** Daily login reward: claimed automatically once per signed-in account, wherever the app opens. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { toast } from '@/components/AppToaster';
import { useAuthContext } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServiceContext';
import { claimDailyReward, type DailyRewardResponse } from '@/features/gacha/services/gachaApi';
import { useAppVisibility } from '@/features/product/hooks/useAppVisibility';
import type { AuthSession } from '@/platform/auth/AuthSession';
import { platformEnvironment } from '@/platform/env/PlatformEnvironment';
import { gachaLog } from '@/utils/logger';

import { gachaStatusOptions } from './gachaQueryOptions';
import { useGachaStatusQuery } from './useGachaQuery';

function useClaimDailyRewardMutation(attemptedRef: React.RefObject<AuthSession | null>) {
  const queryClient = useQueryClient();
  const { authService } = useServices();

  return useMutation({
    mutationFn: (session: AuthSession) => {
      if (session !== authService.getAuthSession())
        throw new DOMException('Authentication changed', 'AbortError');
      // A paused mutation can resume after the effect that scheduled it.
      if (!platformEnvironment.getSnapshot().visible) {
        if (attemptedRef.current === session) attemptedRef.current = null;
        throw new DOMException('App hidden', 'AbortError');
      }
      return claimDailyReward();
    },
    onSettled: (data: DailyRewardResponse | undefined, error, session) => {
      if (session !== authService.getAuthSession()) return;
      if (error?.name === 'AbortError') return;
      const queryKey = gachaStatusOptions(session.userId).queryKey;
      if (!error && !data?.claimed && queryClient.getQueryData(queryKey)?.waitMs === undefined)
        return;
      // A concurrent claim or a retried lost response can return cooldown after a grant.
      void queryClient.invalidateQueries({ queryKey });
    },
  });
}

/**
 * Claims the daily reward after gacha status loads. Attempts once per account session; the
 * server is the sole authority for the 20-hour cooldown.
 */
export function useAutoClaimDailyReward() {
  const { user } = useAuthContext();
  const { authService } = useServices();
  const userId = user?.id ?? null;
  const visible = useAppVisibility();
  const {
    data: status,
    dataUpdatedAt,
    isFetching,
    isError,
    refetch,
  } = useGachaStatusQuery(visible);
  const attemptedRef = useRef<AuthSession | null>(null);
  const { mutate: claim, isPending: isClaimPending } = useClaimDailyRewardMutation(attemptedRef);

  useEffect(() => {
    if (userId === null || user?.isAnonymous) {
      attemptedRef.current = null;
      return;
    }
    const session = authService.getAuthSession();
    if (
      !visible ||
      !platformEnvironment.getSnapshot().visible ||
      isFetching ||
      isError ||
      !session ||
      session.userId !== userId ||
      attemptedRef.current === session ||
      !status ||
      isClaimPending
    )
      return;
    if (status.waitMs) {
      // Hidden time counts towards the deadline, never towards permission to grant.
      const remaining = dataUpdatedAt + status.waitMs - Date.now();
      const timer = window.setTimeout(
        () => {
          if (authService.getAuthSession() === session && platformEnvironment.getSnapshot().visible)
            void refetch({ cancelRefetch: false });
        },
        Math.max(0, Math.min(remaining, 2_147_483_647)),
      );
      return () => window.clearTimeout(timer);
    }
    attemptedRef.current = session;
    claim(session, {
      onSuccess: (data) => {
        if (session === null || authService.getAuthSession() !== session) return;
        if (data.claimed) {
          toast.arrival('success', '每日登录奖励', {
            description: `获得 ${data.normalPacksAdded} 个普通卡包`,
          });
        }
      },
      onError: (error) => {
        if (error.name === 'AbortError' || authService.getAuthSession() !== session) return;
        gachaLog.warn('Auto claim daily reward failed', {}, error);
      },
    });
  }, [
    visible,
    status,
    dataUpdatedAt,
    isFetching,
    isError,
    claim,
    isClaimPending,
    userId,
    user?.isAnonymous,
    authService,
    refetch,
  ]);
}
