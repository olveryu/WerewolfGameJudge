/** Failed delivery retries the original persisted key rather than initiating another debit. */
import { GACHA_OPERATION_KEY } from '@/config/storageKeys';
import { ApiError } from '@/platform/http/ApiError';
import type { IAuthService } from '@/services/types/IAuthService';

import { GachaOperationStore } from '../GachaOperationStore';
import { runGachaOperation } from '../runGachaOperation';

it('persists before sending and retries the original key after lost delivery', async () => {
  const values = new Map<string, string>();
  const store = new GachaOperationStore({
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  });
  const session = { userId: 'user', initialUser: null };
  const auth = { getAuthSession: () => session } as IAuthService;
  const request = { operation: 'open', packType: 'normal' } as const;
  const send = vi.fn(async (key: string) => {
    expect(store.load('user')?.idempotencyKey).toBe(key);
    throw new TypeError('response lost');
  });
  await expect(runGachaOperation(auth, 'user', request, send, store)).rejects.toThrow('待确认');
  const retry = vi.fn(async () => 'committed');
  await expect(runGachaOperation(auth, 'user', request, retry, store)).resolves.toBe('committed');
  expect(retry).toHaveBeenCalledWith(send.mock.calls[0]![0]);
  expect(store.load('user')).toBeNull();
});

it('rejects overlapping requests and retains the original owner on account change', async () => {
  const values = new Map<string, string>();
  const store = new GachaOperationStore({
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  });
  let session = { userId: 'user', initialUser: null };
  const auth = { getAuthSession: () => session } as IAuthService;
  const request = { operation: 'exchange', rewardId: 'avenger' } as const;
  let resolveRequest!: (value: string) => void;
  const pending = runGachaOperation(
    auth,
    'user',
    request,
    () =>
      new Promise<string>((resolve) => {
        resolveRequest = resolve;
      }),
    store,
  );
  const secondSend = vi.fn();
  await expect(runGachaOperation(auth, 'user', request, secondSend, store)).rejects.toThrow(
    '正在确认',
  );
  expect(secondSend).not.toHaveBeenCalled();
  session = { userId: 'other-user', initialUser: null };
  resolveRequest('committed');
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(store.load('user')).not.toBeNull();
  expect(store.load('other-user')).toBeNull();
});

it('ends a definite business rejection without blocking a new intent', async () => {
  const values = new Map<string, string>();
  const store = new GachaOperationStore({
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  });
  const session = { userId: 'user', initialUser: null };
  const auth = { getAuthSession: () => session } as IAuthService;
  const rejection = new ApiError({
    kind: 'http',
    path: '/api/gacha/exchange',
    status: 400,
    reason: 'INSUFFICIENT_SHARDS',
    body: {},
  });
  await expect(
    runGachaOperation(
      auth,
      'user',
      { operation: 'exchange', rewardId: 'avenger' },
      async () => {
        throw rejection;
      },
      store,
    ),
  ).rejects.toBe(rejection);
  expect(store.load('user')).toBeNull();
});

it('settles a pending ticket-era draw the server answers GONE (nothing was spent)', async () => {
  const values = new Map<string, string>();
  const store = new GachaOperationStore({
    getString: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  });
  const legacy = {
    userId: 'user',
    idempotencyKey: '00000000-0000-4000-8000-000000000001',
    createdAtMs: Date.now(),
    request: { operation: 'draw', drawType: 'golden', count: 5 },
  } as const;
  values.set(`${GACHA_OPERATION_KEY}:user`, JSON.stringify(legacy));
  const session = { userId: 'user', initialUser: null };
  const auth = { getAuthSession: () => session } as IAuthService;
  const gone = new ApiError({
    kind: 'http',
    path: '/api/gacha/draw',
    status: 410,
    reason: 'GONE',
    body: {},
  });
  const send = vi.fn(async () => {
    throw gone;
  });
  await expect(runGachaOperation(auth, 'user', legacy.request, send, store)).rejects.toBe(gone);
  expect(send).toHaveBeenCalledWith(legacy.idempotencyKey);
  expect(store.load('user')).toBeNull();
});
