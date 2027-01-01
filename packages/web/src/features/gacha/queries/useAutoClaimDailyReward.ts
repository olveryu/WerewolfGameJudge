/** Daily login reward: claimed automatically once per signed-in account, wherever the app opens. */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

import { toast } from '@/components/AppToaster';
import { useAuthContext } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServiceContext';
import { claimDailyReward, type DailyRewardResponse } from '@/features/gacha/services/gachaApi';
import type { AuthSession } from '@/platform/auth/AuthSession';
import { gachaLog } from '@/utils/logger';

import { gachaStatusOptions } from './gachaQueryOptions';
import { useGachaStatusQuery } from './useGachaQuery';

function useClaimDailyRewardMutation() {
  const queryClient = useQueryClient();
  const { authService } = useServices();

  return useMutation({
    mutationFn: (session: AuthSession) => {
      if (session !== authService.getAuthSession())
        throw new DOMException('Authentication changed', 'AbortError');
      return claimDailyReward();
    },
    onSettled: (data: DailyRewardResponse | undefined, error, session) => {
      if (session !== authService.getAuthSession()) return;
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
  const { data: status, refetch } = useGachaStatusQuery();
  const { mutate: claim, isPending: isClaimPending } = useClaimDailyRewardMutation();
  const attemptedRef = useRef<AuthSession | null>(null);

  useEffect(() => {
    if (userId === null || user?.isAnonymous) {
      attemptedRef.current = null;
      return;
    }
    const session = authService.getAuthSession();
    if (
      !session ||
      session.userId !== userId ||
      attemptedRef.current === session ||
      !status ||
      isClaimPending
    )
      return;
    if (status.waitMs) {
      // Timer expiry requests a fresh decision; it never authorizes a grant.
      const timer = window.setTimeout(
        () => {
          if (authService.getAuthSession() === session) void refetch();
        },
        Math.min(status.waitMs, 2_147_483_647),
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
        if (session === null || authService.getAuthSession() !== session) return;
        gachaLog.warn('Auto claim daily reward failed', {}, error);
      },
    });
  }, [status, claim, isClaimPending, userId, user?.isAnonymous, authService, refetch]);
}
