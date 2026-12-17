import { createOutboxStorage, type DurableCommandRecord } from '@/platform/realtime/outboxStorage';
import { createMemoryTokenStorage } from '@/test-utils/httpClient';

const NOW = 1_700_000_000_000;

function unreadableIsABug(error: Error): never {
  throw error;
}

function record(overrides: Partial<DurableCommandRecord> = {}): DurableCommandRecord {
  return {
    roomCode: '1234',
    roomId: 'room-1',
    userId: 'user-1',
    commandId: 'cmd-1',
    command: { type: 'x' },
    controlledSeat: null,
    label: '标签',
    createdAtMs: NOW,
    ...overrides,
  };
}

describe('outboxStorage', () => {
  it('round-trips records partitioned by room and user, oldest first', () => {
    const storage = createOutboxStorage(createMemoryTokenStorage(), () => NOW, unreadableIsABug);
    storage.save(record({ commandId: 'b', createdAtMs: NOW - 10 }));
    storage.save(record({ commandId: 'a', createdAtMs: NOW - 20 }));
    storage.save(record({ commandId: 'other-room', roomId: 'room-2' }));
    storage.save(record({ commandId: 'other-user', userId: 'user-2' }));

    expect(storage.load('room-1', 'user-1').map((r) => r.commandId)).toEqual(['a', 'b']);
    storage.remove('a');
    expect(storage.load('room-1', 'user-1').map((r) => r.commandId)).toEqual(['b']);
  });

  it('drops records older than the retention window on read', () => {
    let now = NOW;
    const storage = createOutboxStorage(createMemoryTokenStorage(), () => now, unreadableIsABug);
    storage.save(record({ commandId: 'old', createdAtMs: NOW }));
    now = NOW + 24 * 60 * 60 * 1_000 + 1;
    expect(storage.load('room-1', 'user-1')).toEqual([]);
  });

  it('refuses duplicate command IDs', () => {
    const storage = createOutboxStorage(createMemoryTokenStorage(), () => NOW, unreadableIsABug);
    storage.save(record());
    expect(() => storage.save(record())).toThrow('[FAIL-FAST]');
  });

  it('reports and drops only the entry it cannot read, keeping its neighbours', () => {
    const backing = createMemoryTokenStorage();
    const unreadable: Error[] = [];
    const storage = createOutboxStorage(
      backing,
      () => NOW,
      (error) => unreadable.push(error),
    );
    storage.save(record({ commandId: 'good' }));
    backing.set('@room_command_outbox_v3:corrupt', '{not json');
    backing.set(
      '@room_command_outbox_v3:extra',
      JSON.stringify({ ...record({ commandId: 'extra' }), surprise: true }),
    );
    backing.set(
      '@room_command_outbox_v3:misfiled',
      JSON.stringify(record({ commandId: 'elsewhere' })),
    );

    expect(storage.load('room-1', 'user-1').map((r) => r.commandId)).toEqual(['good']);
    expect(unreadable.map((error) => error.message)).toEqual([
      expect.stringContaining('JSON'),
      expect.stringMatching(/unexpected fields/),
      expect.stringMatching(/holds command elsewhere/),
    ]);
    expect([...backing.values.keys()]).toEqual(['@room_command_outbox_v3:good']);
  });

  it('drops a record holding a command the server would refuse, so no later entry resends it', () => {
    const backing = createMemoryTokenStorage();
    const unreadable: Error[] = [];
    const storage = createOutboxStorage(
      backing,
      () => NOW,
      (error) => unreadable.push(error),
    );
    const invalid = [
      record({ commandId: 'a', command: {} }),
      record({ commandId: 'b', command: { type: '' } }),
      record({ commandId: 'c', controlledSeat: -1 }),
      record({ commandId: 'x'.repeat(201) }),
    ];
    for (const bad of invalid) {
      backing.set(`@room_command_outbox_v3:${bad.commandId}`, JSON.stringify(bad));
    }
    expect(storage.load('room-1', 'user-1')).toEqual([]);
    expect(backing.values.size).toBe(0);
    expect(unreadable).toHaveLength(invalid.length);
  });

  it('removes the single-document outbox it replaced', () => {
    const backing = createMemoryTokenStorage();
    backing.set('@room_command_outbox_v2', JSON.stringify({ version: 2, records: [record()] }));
    createOutboxStorage(backing, () => NOW, unreadableIsABug);
    expect(backing.values.size).toBe(0);
  });

  it('keeps command IDs with a backslash storable', () => {
    const storage = createOutboxStorage(createMemoryTokenStorage(), () => NOW, unreadableIsABug);
    storage.save(record({ commandId: 'a\\b' }));
    expect(storage.load('room-1', 'user-1').map((r) => r.commandId)).toEqual(['a\\b']);
  });

  it('discards every record of one room instance and user and nothing else', () => {
    const storage = createOutboxStorage(createMemoryTokenStorage(), () => NOW, unreadableIsABug);
    storage.save(record({ commandId: 'a' }));
    storage.save(record({ commandId: 'b' }));
    storage.save(record({ commandId: 'other-room', roomId: 'room-2' }));
    storage.save(record({ commandId: 'other-user', userId: 'user-2' }));

    expect(storage.discard('room-1', 'user-1')).toBe(2);
    expect(storage.load('room-1', 'user-1')).toEqual([]);
    expect(storage.load('room-2', 'user-1')).toHaveLength(1);
    expect(storage.load('room-1', 'user-2')).toHaveLength(1);
  });

  it('keeps both records when another tab saves between this tab reading and writing', () => {
    // Same origin, same localStorage: tab B writes after tab A's first storage read.
    const backing = createMemoryTokenStorage();
    const tabB = createOutboxStorage(backing, () => NOW, unreadableIsABug);
    let isTabBPending = true;
    const interleave = (): void => {
      if (!isTabBPending) return;
      isTabBPending = false;
      tabB.save(record({ commandId: 'tab-b' }));
    };
    const tabA = createOutboxStorage(
      {
        getString: (key) => {
          const value = backing.getString(key);
          interleave();
          return value;
        },
        set: (key, value) => backing.set(key, value),
        remove: (key) => backing.remove(key),
        keys: (prefix) => {
          const keys = backing.keys(prefix);
          interleave();
          return keys;
        },
      },
      () => NOW,
      unreadableIsABug,
    );

    tabA.save(record({ commandId: 'tab-a' }));

    expect(
      tabB
        .load('room-1', 'user-1')
        .map((r) => r.commandId)
        .sort(),
    ).toEqual(['tab-a', 'tab-b']);
  });
});
