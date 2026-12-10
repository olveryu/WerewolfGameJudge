/**
 * Gacha asset mutations (pack opening, ticket-era replay, shard exchange) and the persisted pending-operation view. Only the
 * lazy gacha pages import this module, so its operation store stays out of start-up.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

import { useAuthContext } from '@/contexts/AuthContext';
import { useServices } from '@/contexts/ServiceContext';
import { userStatsOptions } from '@/features/account/queries/accountQueryOptions';
import {
  type ExchangeResponse,
  exchangeShard,
  type GachaOpenResponse,
  type LegacyDrawResponse,
  openPack,
  type PackType,
  replayLegacyDraw,
} from '@/features/gacha/services/gachaApi';
import {
  type GachaOperationRequest,
  gachaOperationStore,
} from '@/features/gacha/services/GachaOperationStore';
import { runGachaOperation } from '@/features/gacha/services/runGachaOperation';
import { ApiError } from '@/platform/http/ApiError';
import { showAlert } from '@/utils/alert';
import { gachaLog } from '@/utils/logger';

import { gachaStatusOptions } from './gachaQueryOptions';

type LegacyDrawRequest = Extract<GachaOperationRequest, { readonly operation: 'draw' }>;

/** How a pending ticket-era draw settled. */
export type LegacyDrawOutcome =
  | { readonly kind: 'replayed'; readonly response: LegacyDrawResponse }
  | { readonly kind: 'expired' };

/** Opens one pack under the persisted operation; refreshes balances and the collection on success. */
export function useOpenPackMutation() {
  const queryClient = useQueryClient();
  const { authService } = useServices();
  const { user } = useAuthContext();

  return useMutation({
    mutationKey: ['gacha', 'open'],
    onMutate: () => authService.getAuthSession(),
    mutationFn: (packType: PackType) => {
      gachaLog.debug('Pack open requested', { packType });
      return runGachaOperation(
        authService,
        user?.id ?? null,
        { operation: 'open', packType },
        (idempotencyKey) => openPack(packType, idempotencyKey),
      );
    },
    onSuccess: (data: GachaOpenResponse, packType, session) => {
      if (!session || session !== authService.getAuthSession()) return;
      gachaLog.info('open success', {
        packType,
        packId: data.packId,
        rarities: data.cards.map((card) => card.rarity),
      });
      void queryClient.invalidateQueries({ queryKey: gachaStatusOptions(session.userId).queryKey });
      void queryClient.invalidateQueries({ queryKey: userStatsOptions(session.userId).queryKey });
    },
  });
}

/**
 * Settles a ticket-era draw an older client left pending: it replays under its original key. A
 * draw the server committed comes back as it was; one it never committed is 410 GONE — nothing
 * was spent and the tickets are packs now — so the record is settled and the user told so.
 */
export function useReplayLegacyDrawMutation() {
  const queryClient = useQueryClient();
  const { authService } = useServices();
  const { user } = useAuthContext();

  return useMutation({
    mutationKey: ['gacha', 'legacy-draw'],
    onMutate: () => authService.getAuthSession(),
    mutationFn: async (request: LegacyDrawRequest): Promise<LegacyDrawOutcome> => {
      try {
        const response = await runGachaOperation(
          authService,
          user?.id ?? null,
          request,
          (idempotencyKey) => replayLegacyDraw(request.drawType, request.count, idempotencyKey),
        );
        gachaLog.info('legacy draw replayed', {
          drawType: request.drawType,
          count: request.count,
          cards: response.results.length,
        });
        return { kind: 'replayed', response };
      } catch (error) {
        if (error instanceof ApiError && error.isHttp() && error.reason === 'GONE') {
          gachaLog.warn('legacy draw expired after packs', {
            drawType: request.drawType,
            count: request.count,
          });
          return { kind: 'expired' };
        }
        throw error;
      }
    },
    onSuccess: (_outcome, _request, session) => {
      if (!session || session !== authService.getAuthSession()) return;
      void queryClient.invalidateQueries({ queryKey: gachaStatusOptions(session.userId).queryKey });
      void queryClient.invalidateQueries({ queryKey: userStatsOptions(session.userId).queryKey });
    },
  });
}

/** Exchanges shards for one reward under the persisted operation. */
export function useExchangeShardMutation() {
  const queryClient = useQueryClient();
  const { authService } = useServices();
  const { user } = useAuthContext();

  return useMutation({
    onMutate: () => authService.getAuthSession(),
    mutationFn: (rewardId: string) => {
      gachaLog.debug('Exchange requested', { rewardId });
      return runGachaOperation(
        authService,
        user?.id ?? null,
        { operation: 'exchange', rewardId },
        (idempotencyKey) => exchangeShard(rewardId, idempotencyKey),
      );
    },
    onSuccess: (data: ExchangeResponse, _rewardId, session) => {
      if (!session || session !== authService.getAuthSession()) return;
      gachaLog.info('Exchange success', {
        rewardId: data.rewardId,
        cost: data.cost,
        remainingShards: data.remainingShards,
      });
      void queryClient.invalidateQueries({ queryKey: gachaStatusOptions(session.userId).queryKey });
      void queryClient.invalidateQueries({ queryKey: userStatsOptions(session.userId).queryKey });
    },
  });
}

/** Observes persisted uncertainty so recovery stays available after navigation or reload. */
export function usePendingGachaOperation() {
  const { user } = useAuthContext();
  const { authService } = useServices();
  const queryClient = useQueryClient();
  const serialized = useSyncExternalStore(gachaOperationStore.subscribe, () =>
    user ? gachaOperationStore.readSerialized(user.id) : null,
  );
  const pendingOperation = user ? gachaOperationStore.parse(user.id, serialized) : null;

  /** True when the pending operation may be replayed; an expired one asks the user instead. */
  const confirmRecovery = (): boolean => {
    if (pendingOperation === null) return false;
    if (!gachaOperationStore.isExpired(pendingOperation)) return true;
    const session = authService.getAuthSession();
    showAlert(
      '操作已超过恢复期限',
      `无法确认原操作是否成功，不再重发。请核对余额与收藏，必要时通过反馈提供操作号：${pendingOperation.idempotencyKey}`,
      {
        kind: 'confirm',
        dismiss: { label: '保留待核对', onPress: () => undefined },
        confirm: {
          label: '结束等待',
          onPress: () => {
            if (
              session === null ||
              authService.getAuthSession() !== session ||
              session.userId !== pendingOperation.userId
            ) {
              return;
            }
            gachaLog.warn('Expired operation acknowledged with unknown outcome', {
              userId: pendingOperation.userId,
              idempotencyKey: pendingOperation.idempotencyKey,
              createdAtMs: pendingOperation.createdAtMs,
              ...pendingOperation.request,
            });
            gachaOperationStore.complete(pendingOperation);
            void queryClient.invalidateQueries({
              queryKey: gachaStatusOptions(session.userId).queryKey,
            });
            void queryClient.invalidateQueries({
              queryKey: userStatsOptions(session.userId).queryKey,
            });
          },
        },
      },
    );
    return false;
  };
  return { pendingOperation, confirmRecovery };
}
