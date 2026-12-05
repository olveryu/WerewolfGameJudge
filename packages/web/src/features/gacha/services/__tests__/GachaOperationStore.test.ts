/** Unknown asset delivery survives recreation without changing owner, key or parameters. */
import { GACHA_OPERATION_KEY } from '@/config/storageKeys';

import { GachaOperationStore } from '../GachaOperationStore';

function createStorage() {
  const values = new Map<string, string>();
  return {
    getString: (key: string) => values.get(key),
    set: (key: string, value: string) => values.set(key, value),
    remove: (key: string) => values.delete(key),
  };
}

describe('GachaOperationStore', () => {
  const request = { operation: 'open', packType: 'normal' } as const;

  it('restores the same request after recreation and isolates accounts', () => {
    const storage = createStorage();
    const first = new GachaOperationStore(storage).begin('user-a', request);
    const restored = new GachaOperationStore(storage);
    expect(restored.begin('user-a', request)).toEqual(first);
    expect(restored.load('user-b')).toBeNull();
    expect(() => restored.begin('user-a', { ...request, packType: 'golden' })).toThrow(
      '先恢复原操作',
    );
    restored.complete(first);
    expect(restored.begin('user-a', request).idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it('replays a pending ticket-era draw but never starts a new one', () => {
    const storage = createStorage();
    const legacy = {
      userId: 'user-a',
      idempotencyKey: '00000000-0000-4000-8000-000000000001',
      createdAtMs: Date.now(),
      request: { operation: 'draw', drawType: 'normal', count: 10 },
    } as const;
    storage.set(`${GACHA_OPERATION_KEY}:user-a`, JSON.stringify(legacy));
    const store = new GachaOperationStore(storage);
    expect(store.begin('user-a', legacy.request)).toEqual(legacy);
    store.complete(legacy);
    expect(() => store.begin('user-a', legacy.request)).toThrow('never started anew');
    expect(store.load('user-a')).toBeNull();
  });

  it('retains expired uncertainty instead of silently creating another debit', () => {
    const store = new GachaOperationStore(createStorage());
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    try {
      const operation = store.begin('user-a', request);
      clock.mockReturnValue(1_000 + 24 * 60 * 60 * 1_000);
      expect(() => store.begin('user-a', request)).toThrow('超过24小时');
      expect(store.load('user-a')).toEqual(operation);
    } finally {
      clock.mockRestore();
    }
  });
});
