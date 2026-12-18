import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';

import { RoomCreationIntentStore } from '@/features/room/services/RoomCreationIntentStore';

describe('RoomCreationIntentStore', () => {
  beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('serializes independent pages claiming the same or different configurations', async () => {
    const a = new RoomCreationIntentStore();
    const b = new RoomCreationIntentStore();
    const [x, replay, other] = await Promise.all([
      a.getOrCreate('same'),
      b.getOrCreate('same'),
      b.getOrCreate('other'),
    ]);
    expect(replay).toBe(x);
    expect(other).not.toBe(x);
    await expect(a.complete('same', other)).rejects.toThrow('another intent');
    await b.complete('same', x);
    const [y] = await Promise.all([b.getOrCreate('same'), a.complete('same', x)]);
    expect(y).not.toBe(x);
    await expect(a.getOrCreate('same')).resolves.toBe(y);
    await expect(a.getOrCreate('other')).resolves.toBe(other);
  });

  it('rejects a write rolled back after request success', async () => {
    const add = IDBObjectStore.prototype.add;
    vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(function (
      this: IDBObjectStore,
      value,
    ) {
      const request = add.call(this, value);
      request.onsuccess = () => this.transaction.abort();
      return request;
    });
    await expect(new RoomCreationIntentStore().getOrCreate('intent')).rejects.toThrow();
  });

  it.each([{ creationId: ' ' }, { creationId: 'id', retry: true }])(
    'rejects corrupt stored fields without replacing the record',
    async (fields) => {
      const store = new RoomCreationIntentStore();
      const add = IDBObjectStore.prototype.add;
      vi.spyOn(IDBObjectStore.prototype, 'add').mockImplementationOnce(function (
        this: IDBObjectStore,
      ) {
        return add.call(this, { intentKey: 'intent', ...fields });
      });
      await store.getOrCreate('intent');
      await expect(store.getOrCreate('intent')).rejects.toThrow('Invalid stored');
      await expect(store.complete('intent', 'id')).rejects.toThrow('Invalid stored');
    },
  );

  it.each(['', ' ', 'x'.repeat(129)])(
    'rejects invalid completion IDs even with no pending intents',
    async (id) => {
      await expect(new RoomCreationIntentStore().complete('intent', id)).rejects.toThrow(
        'Invalid room creation ID',
      );
    },
  );
});
