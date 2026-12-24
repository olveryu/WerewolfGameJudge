import { act, renderHook } from '@testing-library/react';
import type { MockedFunction } from 'vitest';

import { KeyLook } from '@/components/keyPress';
import { RoomOperationConflictError } from '@/features/room/controllers/roomOperationConflict';
import {
  type RoomCommandStepOptions,
  useRoomCommandSubmission,
} from '@/features/room/controllers/useRoomCommandSubmission';
import { LEAVE_GONE_ROOM_ACTION } from '@/features/room/navigation/roomFlowNavigation';
import type { DispatchOutcome } from '@/platform/realtime/types';
import {
  domainRejectedRoomCommand,
  rejectedRoomCommand,
  successfulRoomCommand,
  testRoomState,
  undeliveredRoomCommand,
} from '@/test-utils/roomCommand';
import { showActionAlert, showErrorToast, showNoticeToast } from '@/utils/alertPresets';
import { roomScreenLog } from '@/utils/logger';

vi.mock('@/utils/alertPresets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/alertPresets')>()),
  showErrorToast: vi.fn(),
  showNoticeToast: vi.fn(),
  showActionAlert: vi.fn(),
}));

const mockShowErrorToast = showErrorToast as MockedFunction<typeof showErrorToast>;
const mockShowNoticeToast = showNoticeToast as MockedFunction<typeof showNoticeToast>;
const state = testRoomState('werewolf');

describe('useRoomCommandSubmission', () => {
  it('lets an opt-in inline presenter handle decisions but never hides transport failures', async () => {
    const onRejection = vi.fn(() => true);
    const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
    await act(async () => {
      await result.current.submit('操作', async () => rejectedRoomCommand('stale'), {
        actionKey: null,
        onRejection,
      });
    });
    expect(onRejection).toHaveBeenCalledWith('stale', '请重试');
    expect(mockShowErrorToast).not.toHaveBeenCalled();
    onRejection.mockClear();
    await act(async () => {
      await result.current.submit('操作', async () => undeliveredRoomCommand(), {
        actionKey: null,
        onRejection,
      });
    });
    expect(onRejection).not.toHaveBeenCalled();
    expect(mockShowErrorToast).toHaveBeenCalledWith('操作失败', '请重试');
  });

  it('keeps the default notice when the inline presenter declines a rejection', async () => {
    const { result } = renderHook(() => useRoomCommandSubmission(() => '权限不足'));
    await act(async () => {
      await result.current.submit('操作', async () => rejectedRoomCommand('forbidden'), {
        actionKey: null,
        onRejection: () => false,
      });
    });
    expect(mockShowNoticeToast).toHaveBeenCalledWith('操作失败', '权限不足');
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('accepts only an authoritative committed success', async () => {
    const operation = vi.fn(async () => successfulRoomCommand(state, 'clear-command'));
    const getFailureMessage = vi.fn(() => '不应读取失败文案');
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));
    let succeeded: boolean | null = null;

    await act(async () => {
      succeeded = await result.current.submit('清空座位', operation, { actionKey: null });
    });

    expect(succeeded).toBe(true);
    expect(getFailureMessage).not.toHaveBeenCalled();
    expect(mockShowErrorToast).not.toHaveBeenCalled();
  });

  it('exposes and clears the key of the action currently being submitted', async () => {
    let resolveOperation!: (outcome: DispatchOutcome<typeof state>) => void;
    const operation = new Promise<DispatchOutcome<typeof state>>((resolve) => {
      resolveOperation = resolve;
    });
    const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
    let submission!: Promise<boolean>;

    act(() => {
      submission = result.current.submit('开始游戏', () => operation, { actionKey: 'start-game' });
    });
    expect(result.current.commands.holds('any')).toBe(true);
    expect(result.current.commands.lookOf('start-game')).toBe(KeyLook.busy);

    await act(async () => {
      resolveOperation(successfulRoomCommand(state, 'start-command'));
      await submission;
    });
    expect(result.current.commands.holds('any')).toBe(false);
    expect(result.current.commands.lookOf('start-game')).toBe(KeyLook.idle);
  });

  it('fails fast on an overlapping gesture, naming the operation that holds the lock', async () => {
    let resolveOperation!: (outcome: DispatchOutcome<typeof state>) => void;
    const operation = new Promise<DispatchOutcome<typeof state>>((resolve) => {
      resolveOperation = resolve;
    });
    const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
    let submission!: Promise<boolean>;
    act(() => {
      submission = result.current.submit('评选 MVP', () => operation, { actionKey: 'select-mvp' });
    });

    const second = vi.fn(async () => successfulRoomCommand(state));
    // A second command while one runs bypassed the room's keys: it throws at the call, at once.
    let conflict: unknown = null;
    try {
      void result.current.submit('重新开始', second, { actionKey: 'restart' });
    } catch (error) {
      conflict = error;
    }
    expect(conflict).toBeInstanceOf(RoomOperationConflictError);
    expect(conflict).toMatchObject({ message: 'Room command submission already in progress' });
    expect(JSON.stringify(conflict)).not.toMatch(/select-mvp|评选 MVP|重新开始/);
    expect(second).not.toHaveBeenCalled();
    expect(result.current.commands.lookOf('select-mvp')).toBe(KeyLook.busy);

    await act(async () => {
      resolveOperation(successfulRoomCommand(state, 'mvp-command'));
      await submission;
    });
    expect(result.current.commands.holds('any')).toBe(false);
  });

  it('presents an authoritative rejection through the supplied game message policy', async () => {
    const rejection = rejectedRoomCommand<typeof state>('invalid_status', 'clear-command');
    const getFailureMessage = vi.fn(() => '当前状态不允许此操作');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => rejection);
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));
    let succeeded: boolean | null = null;

    await act(async () => {
      succeeded = await result.current.submit('清空座位', operation, { actionKey: null });
    });

    expect(succeeded).toBe(false);
    expect(getFailureMessage).toHaveBeenCalledWith(rejection);
    expect(mockShowNoticeToast).toHaveBeenCalledWith('清空座位失败', '当前状态不允许此操作');
    expect(mockShowErrorToast).not.toHaveBeenCalled();
  });

  it('leaves a committed domain rejection to the game when it presents it from state', async () => {
    const rejection = domainRejectedRoomCommand(state, '目标玩家不存在', 'night-command');
    const getFailureMessage = vi.fn(() => '不应读取失败文案');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => rejection);
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));
    let succeeded: boolean | null = null;

    await act(async () => {
      succeeded = await result.current.submit('操作', operation, {
        actionKey: null,
        domainRejection: 'state',
      });
    });

    expect(succeeded).toBe(false);
    expect(mockShowErrorToast).not.toHaveBeenCalled();
    expect(mockShowNoticeToast).not.toHaveBeenCalled();
  });

  it('still notifies a pre-commit rejection when domain rejections are presented from state', async () => {
    const rejection = rejectedRoomCommand<typeof state>('action_step_changed', 'night-command');
    const getFailureMessage = vi.fn(() => '当前行动步骤已变化，请重新选择');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => rejection);
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));

    await act(async () => {
      await result.current.submit('操作', operation, { actionKey: null, domainRejection: 'state' });
    });

    expect(mockShowNoticeToast).toHaveBeenCalledWith('操作失败', '当前行动步骤已变化，请重新选择');
  });

  it('alerts an undelivered command regardless of the rejection presentation', async () => {
    const outcome = undeliveredRoomCommand<typeof state>('network', 'night-command');
    const getFailureMessage = vi.fn(() => '网络异常，请检查网络后重试');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => outcome);
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));

    await act(async () => {
      await result.current.submit('操作', operation, { actionKey: null, domainRejection: 'state' });
    });

    expect(mockShowErrorToast).toHaveBeenCalledWith('操作失败', '网络异常，请检查网络后重试');
  });

  it('toastAndRethrow: an undelivered command toasts and rejects so an open dialog stays up for retry', async () => {
    const outcome = undeliveredRoomCommand<typeof state>('network', 'night-command');
    const getFailureMessage = vi.fn(() => '网络异常，请检查网络后重试');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => outcome);
    const { result } = renderHook(() => useRoomCommandSubmission(getFailureMessage));

    await act(async () => {
      await expect(
        result.current.submit('确认查验结果', operation, {
          actionKey: null,
          transportFailure: 'toastAndRethrow',
        }),
      ).rejects.toMatchObject({ name: 'RoomCommandUndeliveredError' });
    });

    expect(mockShowErrorToast).toHaveBeenCalledWith(
      '确认查验结果失败',
      '网络异常，请检查网络后重试',
    );
    expect(result.current.commands.holds('any')).toBe(false);
  });

  it('toastAndRethrow: a thrown transport error toasts and rethrows the same error', async () => {
    const error = new Error('private-target', { cause: new Error('private-skill') });
    const logError = vi.spyOn(roomScreenLog, 'error');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => {
      throw error;
    });
    const { result } = renderHook(() => useRoomCommandSubmission(() => '不应读取失败文案'));

    await act(async () => {
      await expect(
        result.current.submit('确认查验结果', operation, {
          actionKey: null,
          transportFailure: 'toastAndRethrow',
        }),
      ).rejects.toBe(error);
    });
    expect(logError).toHaveBeenCalledWith(
      '[room.command] unexpected error',
      {},
      expect.objectContaining({ message: 'room.command failed' }),
    );
    expect(logError.mock.calls.at(-1)?.[2]).not.toHaveProperty('cause');
    logError.mockRestore();
    expect(mockShowErrorToast).toHaveBeenCalledWith(
      '确认查验结果失败',
      '确认查验结果失败，请稍后重试',
    );
  });

  it('toastAndRethrow never rethrows a decision: a rejection resolves false and notifies', async () => {
    const rejection = rejectedRoomCommand<typeof state>('action_step_changed', 'night-command');
    const operation = vi.fn(async (): Promise<DispatchOutcome<typeof state>> => rejection);
    const { result } = renderHook(() => useRoomCommandSubmission(() => '当前行动步骤已变化'));
    let succeeded: boolean | null = null;

    await act(async () => {
      succeeded = await result.current.submit('操作', operation, {
        actionKey: null,
        transportFailure: 'toastAndRethrow',
      });
    });

    expect(succeeded).toBe(false);
    expect(mockShowNoticeToast).toHaveBeenCalledWith('操作失败', '当前行动步骤已变化');
  });

  it('shows a room the server no longer has as an alert whose only key leaves for Home', async () => {
    const { result } = renderHook(() => useRoomCommandSubmission(() => '房间不存在或已解散'));
    const unavailable: DispatchOutcome<typeof state> = { kind: 'unavailable', commandId: 'gone' };
    for (const outcome of [unavailable, rejectedRoomCommand<typeof state>('no_state')]) {
      await act(async () => {
        await result.current.submit('操作', async () => outcome, {
          actionKey: null,
          onRejection: () => true,
          domainRejection: 'state',
        });
      });
    }
    expect(showActionAlert).toHaveBeenCalledTimes(2);
    expect(showActionAlert).toHaveBeenCalledWith(
      '操作失败',
      '房间不存在或已解散',
      LEAVE_GONE_ROOM_ACTION,
    );
    expect(mockShowErrorToast).not.toHaveBeenCalled();
  });

  describe('submitSequence', () => {
    function deferred<T>() {
      let resolve!: (value: T) => void;
      const promise = new Promise<T>((settle) => {
        resolve = settle;
      });
      return { promise, resolve };
    }

    it('holds the room under its own label and key from the call until the whole work settles', async () => {
      const local = deferred<void>();
      const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
      let sequence!: Promise<boolean>;
      act(() => {
        sequence = result.current.submitSequence(
          '提交画作',
          { actionKey: 'draw' },
          async (step) => {
            const reserved = await step(
              '预留画作',
              async () => successfulRoomCommand(state, 'reserve'),
              {},
            );
            if (!reserved) return false;
            await local.promise;
            return true;
          },
        );
        // Held synchronously, before any microtask: a key's action awaits nothing before calling it.
        expect(result.current.commands.running()).toEqual({ key: 'draw', label: '提交画作' });
      });
      // The first command settled, the local work still runs: the room stays held.
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.commands.running()).toEqual({ key: 'draw', label: '提交画作' });
      expect(result.current.commands.holds('any')).toBe(true);
      expect(result.current.commands.lookOf('draw')).toBe(KeyLook.busy);

      let succeeded: boolean | null = null;
      await act(async () => {
        local.resolve();
        succeeded = await sequence;
      });
      expect(succeeded).toBe(true);
      expect(result.current.commands.running()).toBeNull();
      expect(result.current.commands.holds('any')).toBe(false);
    });

    it('stops at a rejected step, presenting it once by the step label', async () => {
      const after = vi.fn();
      const { result } = renderHook(() => useRoomCommandSubmission(() => '已经交过了'));
      let succeeded: boolean | null = null;
      await act(async () => {
        succeeded = await result.current.submitSequence(
          '提交画作',
          { actionKey: 'draw' },
          async (step) => {
            if (!(await step('预留画作', async () => rejectedRoomCommand('stale'), {})))
              return false;
            after();
            return true;
          },
        );
      });
      expect(succeeded).toBe(false);
      expect(after).not.toHaveBeenCalled();
      expect(mockShowNoticeToast).toHaveBeenCalledTimes(1);
      expect(mockShowNoticeToast).toHaveBeenCalledWith('预留画作失败', '已经交过了');
      expect(mockShowErrorToast).not.toHaveBeenCalled();
      expect(result.current.commands.holds('any')).toBe(false);
    });

    it('presents a transport failure of a step once and never rethrows it', async () => {
      const { result } = renderHook(() => useRoomCommandSubmission(() => '网络异常'));
      let succeeded: boolean | null = null;
      await act(async () => {
        succeeded = await result.current.submitSequence(
          '提交画作',
          { actionKey: 'draw' },
          async (step) => step('预留画作', async () => undeliveredRoomCommand(), {}),
        );
      });
      expect(succeeded).toBe(false);
      expect(mockShowErrorToast).toHaveBeenCalledTimes(1);
      expect(mockShowErrorToast).toHaveBeenCalledWith('预留画作失败', '网络异常');
    });

    it('keeps a step from rethrowing even when a wider options object carries toastAndRethrow', async () => {
      // Reaches a step the way a rest spread does: no excess-property check, the field is present.
      const wider = {
        domainRejection: 'toast' as const,
        transportFailure: 'toastAndRethrow' as const,
      };
      const options: RoomCommandStepOptions = wider;
      const logError = vi.spyOn(roomScreenLog, 'error');
      const { result } = renderHook(() => useRoomCommandSubmission(() => '网络异常'));
      let succeeded: boolean | null = null;
      await act(async () => {
        succeeded = await result.current.submitSequence(
          '提交画作',
          { actionKey: 'draw' },
          async (step) => step('预留画作', async () => undeliveredRoomCommand(), options),
        );
      });
      expect(succeeded).toBe(false);
      expect(mockShowErrorToast).toHaveBeenCalledTimes(1);
      expect(mockShowErrorToast).toHaveBeenCalledWith('预留画作失败', '网络异常');
      expect(logError).not.toHaveBeenCalled();
      logError.mockRestore();
    });

    it('logs a thrown local step once and shows it once under the sequence label', async () => {
      const logError = vi.spyOn(roomScreenLog, 'error');
      const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
      let succeeded: boolean | null = null;
      await act(async () => {
        succeeded = await result.current.submitSequence(
          '提交画作',
          { actionKey: 'draw' },
          async (step) => {
            if (!(await step('预留画作', async () => successfulRoomCommand(state, 'r'), {})))
              return false;
            throw new Error('upload rejected: too_large');
          },
        );
      });
      expect(succeeded).toBe(false);
      expect(logError).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalledWith(
        '[room.sequence] unexpected error',
        {},
        expect.objectContaining({ message: 'room.sequence failed' }),
      );
      expect(mockShowErrorToast).toHaveBeenCalledTimes(1);
      expect(mockShowErrorToast).toHaveBeenCalledWith('提交画作失败', '提交画作失败，请重试');
      expect(result.current.commands.holds('any')).toBe(false);
      logError.mockRestore();
    });

    it('fails fast when the room is already held, without exposing either action', async () => {
      const local = deferred<void>();
      const { result } = renderHook(() => useRoomCommandSubmission(() => '请重试'));
      let sequence!: Promise<boolean>;
      act(() => {
        sequence = result.current.submitSequence('提交画作', { actionKey: 'draw' }, async () => {
          await local.promise;
          return true;
        });
      });
      const work = vi.fn(async () => true);
      expect(() => result.current.submitSequence('送出互动', { actionKey: 'react' }, work)).toThrow(
        RoomOperationConflictError,
      );
      expect(() =>
        result.current.submit('继续', async () => successfulRoomCommand(state), {
          actionKey: 'next',
        }),
      ).toThrow('Room command submission already in progress');
      expect(work).not.toHaveBeenCalled();
      await act(async () => {
        local.resolve();
        await sequence;
      });
      expect(result.current.commands.holds('any')).toBe(false);
    });
  });
});
