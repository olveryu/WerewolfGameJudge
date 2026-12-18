/** Pending room creations shared by all pages in one storage partition. */
import { newRequestId } from '@game-judge/game-engine/platform/identifiers';
import { z } from 'zod';

const DATABASE = 'room-creation-intents';
const STORE = 'intents';
const creationIdSchema = z
  .string()
  .max(128)
  .refine((id) => id.trim().length > 0);
const intentSchema = z.strictObject({
  intentKey: z.string().min(1),
  creationId: creationIdSchema,
});

export interface RoomCreationIntentRepository {
  getOrCreate(intentKey: string): Promise<string>;
  complete(intentKey: string, creationId: string): Promise<void>;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Room creation storage upgrade blocked'));
    };
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'intentKey' });
      store.createIndex('creationId', 'creationId', { unique: true });
    };
    request.onerror = () =>
      reject(request.error ?? new Error('Opening room creation storage failed'));
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Reading room creation storage failed'));
  });
}

async function transact<T>(
  intentKey: string,
  apply: (store: IDBObjectStore, currentId: string | undefined) => T,
): Promise<T> {
  if (!intentKey.length) throw new Error('Room creation intent key must not be empty');
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Room creation storage transaction failed'));
    });
    const store = tx.objectStore(STORE);
    const operation = async () => {
      const raw: unknown = await read(store.get(intentKey));
      if (raw === undefined) return apply(store, undefined);
      const parsed = intentSchema.safeParse(raw);
      if (!parsed.success || parsed.data.intentKey !== intentKey) {
        throw new Error('Invalid stored room creation intent');
      }
      return apply(store, parsed.data.creationId);
    };
    // A successful request can still be rolled back, e.g. at quota enforcement.
    const [result] = await Promise.all([operation(), committed]);
    return result;
  } finally {
    db.close();
  }
}

export class RoomCreationIntentStore implements RoomCreationIntentRepository {
  getOrCreate(intentKey: string): Promise<string> {
    return transact(intentKey, (store, currentId) => {
      if (currentId !== undefined) return currentId;
      const creationId = creationIdSchema.parse(newRequestId());
      store.add({ intentKey, creationId });
      return creationId;
    });
  }

  async complete(intentKey: string, creationId: string): Promise<void> {
    if (!creationIdSchema.safeParse(creationId).success)
      throw new Error('Invalid room creation ID');
    await transact(intentKey, async (store, currentId) => {
      if (currentId === creationId) {
        store.delete(intentKey);
        return;
      }
      // An absent generation is already complete, but an ID owned by another intent is invalid.
      if ((await read(store.index('creationId').getKey(creationId))) !== undefined) {
        throw new Error('Room creation ID belongs to another intent');
      }
    });
  }
}
