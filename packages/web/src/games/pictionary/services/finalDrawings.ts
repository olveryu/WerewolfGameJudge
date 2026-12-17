/** Immutable delivery payloads, never editor state. Only the collecting task can claim a PNG. */
import {
  PICTIONARY_DRAWING_MAX_BYTES,
  PICTIONARY_MAX_PLAYERS,
  type PictionaryState,
} from '@game-judge/game-engine/games/pictionary/public';
import type { RoomSnapshot } from '@game-judge/game-engine/platform/protocol/roomSnapshot';
import { z } from 'zod';

import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

const DATABASE = 'pictionary-final-drawings';
const STORE = 'deliveries';
const ROOM_LIFETIME_MS = 24 * 60 * 60 * 1_000;
const MAX_RECORDS = 2 * PICTIONARY_MAX_PLAYERS;

const scopeSchema = z.strictObject({
  roomId: z.string().min(1),
  userId: z.string().min(1),
  roundId: z.string().min(1),
  stepIndex: z.int().nonnegative(),
  chainId: z.string().min(1),
  seat: z.int().nonnegative(),
  controlledSeat: z.int().nonnegative().nullable(),
});
export type DrawingScope = z.infer<typeof scopeSchema>;

const recordSchema = z.strictObject({
  scope: scopeSchema,
  revision: z.int().positive(),
  createdAt: z.int().positive(),
  source: z.string().min(1),
  png: z
    .instanceof(Blob)
    .refine(
      (blob) =>
        blob.type === 'image/png' && blob.size > 0 && blob.size <= PICTIONARY_DRAWING_MAX_BYTES,
    ),
});
type FinalDrawing = z.infer<typeof recordSchema>;

// An IndexedDB AbortError is a storage failure, not an aborted fetch or navigation.
export class DrawingStorageError extends AggregateError {}

function key(scope: DrawingScope): string {
  return JSON.stringify(scopeSchema.parse(scope));
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE);
      store.createIndex('createdAt', 'createdAt');
      store.createIndex('owner', ['scope.roomId', 'scope.userId']);
    };
    request.onerror = () => reject(request.error ?? new Error('Opening drawing storage failed'));
    request.onsuccess = () => resolve(request.result);
  });
}

function read<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Reading drawing storage failed'));
  });
}

/** Request success is not commit: a quota failure can still abort the transaction. */
async function transact<T>(work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new Error('Drawing storage transaction aborted'));
    });
    const [result] = await Promise.all([work(tx.objectStore(STORE)), done]);
    return result;
  } finally {
    db.close();
  }
}

/** The first writer wins across tabs. Never substitute another tab's strokes for its PNG. */
export async function claimFinalDrawing(
  scope: DrawingScope,
  candidate?: Pick<FinalDrawing, 'png' | 'source' | 'revision'>,
): Promise<FinalDrawing | null> {
  try {
    return await transact(async (store) => {
      const id = key(scope);
      const raw: unknown = await read(store.get(id));
      if (raw !== undefined) {
        const existing = recordSchema.safeParse(raw);
        if (!existing.success || key(existing.data.scope) !== id) {
          throw new Error('Invalid stored final drawing');
        }
        return existing.data;
      }
      if (!candidate) return null;
      if ((await read(store.count())) >= MAX_RECORDS) throw new Error('Final drawing storage full');
      const record = recordSchema.parse({ ...candidate, scope, createdAt: Date.now() });
      store.add(record, id);
      return record;
    });
  } catch (cause) {
    throw new DrawingStorageError([cause], 'Could not access final drawing delivery');
  }
}

/** Only newer authority can retire a task. A stale tab cannot sweep a later round's records. */
export async function reconcileFinalDrawings(
  roomId: string,
  userId: string,
  { state, revision }: RoomSnapshot<PictionaryState>,
): Promise<void> {
  try {
    await transact(async (store) => {
      const expired = await read(
        store.index('createdAt').getAllKeys(IDBKeyRange.upperBound(Date.now() - ROOM_LIFETIME_MS)),
      );
      for (const id of expired) store.delete(id);
      const owner = store.index('owner');
      const ids = await read(owner.getAllKeys([roomId, userId]));
      for (const id of ids) {
        const raw: unknown = await read(store.get(id));
        const parsed = recordSchema.safeParse(raw);
        if (!parsed.success || key(parsed.data.scope) !== id)
          throw new Error('Invalid final drawing during cleanup');
        const { scope, revision: savedAt } = parsed.data;
        if (revision <= savedAt) continue;
        const entry = state.chains.find((chain) => chain.id === scope.chainId)?.entries[
          scope.stepIndex
        ];
        if (
          state.roundId !== scope.roundId ||
          state.stepIndex > scope.stepIndex ||
          entry?.authorSeat === scope.seat
        ) {
          store.delete(id);
        }
      }
    });
  } catch (error) {
    handleError(new DrawingStorageError([error], 'Final drawing cleanup failed'), {
      label: '清理本地画作',
      logger: roomScreenLog,
      alertMessage: '请检查浏览器存储权限和可用空间，重新进入房间后会再次清理。',
    });
  }
}
