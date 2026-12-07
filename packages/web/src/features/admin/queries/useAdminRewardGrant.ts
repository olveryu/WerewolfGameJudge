/** Admin grant orchestration with persisted request identity and explicit uncertain outcomes. */
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import {
  type AdminRewardGrant,
  type AdminRewardInput,
  adminRewardInputSchema,
} from '@/features/admin/model/adminRewards';
import { fetchUserRewards, grantUserReward } from '@/features/admin/services/adminApi';
import { AdminApiError } from '@/features/admin/services/adminAuth';
import {
  clearAdminRewardOperation,
  readAdminRewardOperation,
  writeAdminRewardOperation,
} from '@/features/admin/services/adminRewardOperationStore';
import { handleError } from '@/utils/errorPipeline';
import { log } from '@/utils/logger';

import { adminQueryOptions } from './adminQueryOptions';

const adminLog = log.extend('AdminRewards');
/** Statuses with which the server refused the grant: nothing was granted. */
const REJECTED_GRANT_STATUSES: readonly number[] = [400, 401, 403, 404, 409];
type GrantState =
  | { kind: 'draft' }
  | { kind: 'review'; input: AdminRewardInput }
  | { kind: 'unresolved'; input: AdminRewardInput }
  | { kind: 'success'; grant: AdminRewardGrant };

/** The form a recipient's details open with. */
const DRAFT_DEFAULTS = { packType: 'golden', count: '100', reason: '' } as const;

/** Own one recipient's form, persisted retry, and authoritative reward query. */
export function useAdminRewardGrant(userId: string) {
  const [state, setState] = useState<GrantState>(() => {
    const input = readAdminRewardOperation(userId);
    return input === null ? { kind: 'draft' } : { kind: 'unresolved', input };
  });
  const [packType, setPackType] = useState<AdminRewardInput['packType']>(DRAFT_DEFAULTS.packType);
  const [count, setCount] = useState<string>(DRAFT_DEFAULTS.count);
  const [reason, setReason] = useState<string>(DRAFT_DEFAULTS.reason);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const rewards = useQuery({
    ...adminQueryOptions('rewards', userId, (signal) => fetchUserRewards(userId, signal)),
  });

  function review() {
    const parsed = adminRewardInputSchema.safeParse({
      id: crypto.randomUUID(),
      packType,
      count: Number(count),
      reason,
    });
    if (!/^\d+$/.test(count) || !parsed.success) {
      setError('数量须为 1 至 10000 的整数，备注须填写且不超过 200 字');
      return;
    }
    setError(null);
    setState({ kind: 'review', input: parsed.data });
  }

  async function submit() {
    if (isSubmittingRef.current || (state.kind !== 'review' && state.kind !== 'unresolved')) return;
    const input = state.input;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      writeAdminRewardOperation(userId, input);
      setState({ kind: 'unresolved', input });
      const grant = await grantUserReward(userId, input);
      clearAdminRewardOperation(userId);
      setState({ kind: 'success', grant });
      void rewards.refetch();
    } catch (cause) {
      // The page shows the failure in place (`error`, and the unresolved notice), so no toast.
      handleError(cause, {
        label: '发放奖励',
        logger: adminLog,
        feedback: false,
        expectedCodes: [...REJECTED_GRANT_STATUSES],
      });
      if (cause instanceof AdminApiError && REJECTED_GRANT_STATUSES.includes(cause.status)) {
        if (cause.status !== 401 && cause.status !== 403) {
          clearAdminRewardOperation(userId);
          setState({ kind: 'draft' });
        }
        const message =
          cause.status === 401 || cause.status === 403
            ? '管理员验证失败，请重新登录'
            : cause.status === 404
              ? '用户不存在'
              : cause.status === 409
                ? '发放编号冲突，请核对发放记录'
                : '发放参数无效，请检查数量和备注';
        setError(message);
      } else {
        setError('尚未确认到账结果，请重试本次发放');
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  function edit() {
    if (state.kind === 'unresolved' || isSubmittingRef.current) return;
    setError(null);
    setState({ kind: 'draft' });
  }

  return {
    state,
    /**
     * Closing the details loses a grant being written or reviewed; an unresolved grant is kept
     * (`adminRewardOperationStore`) and a finished one is done.
     */
    hasUnsavedGrant:
      state.kind === 'review' ||
      (state.kind === 'draft' &&
        (packType !== DRAFT_DEFAULTS.packType ||
          count !== DRAFT_DEFAULTS.count ||
          reason !== DRAFT_DEFAULTS.reason)),
    packType,
    setPackType,
    count,
    setCount,
    reason,
    setReason,
    error,
    isSubmitting,
    rewards,
    review,
    submit,
    edit,
  };
}
