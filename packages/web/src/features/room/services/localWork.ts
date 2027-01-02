import { z } from 'zod';

import { type DrawingDraft, isDrawingColor } from '@/features/drawing/model/drawing';
import { prefixedStorageKey, storage } from '@/platform/storage/localStorage';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

const point = z.object({ x: z.number(), y: z.number() });
const brush = {
  id: z.string(),
  color: z.custom<`#${string}`>(isDrawingColor),
  width: z.literal([5, 14, 30]),
};
const element = z.discriminatedUnion('kind', [
  z.object({ ...brush, kind: z.enum(['brush', 'eraser']), points: z.array(point) }),
  z.object({ ...brush, kind: z.enum(['line', 'rectangle', 'ellipse']), start: point, end: point }),
  z.object({
    ...brush,
    kind: z.literal('fill'),
    rectangles: z.array(point.extend({ width: z.number(), height: z.number() })),
  }),
]);
const pair = z.object({ text: z.string(), prompt: z.string() });
const workSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('text'),
    text: z.string(),
    prompt: z.string().optional(),
    lastValid: pair.optional(),
  }),
  z.object({ kind: z.literal('drawing'), elements: z.array(element) }),
]);
export type LocalWork =
  | {
      kind: 'text';
      text: string;
      prompt?: string | undefined;
      lastValid?: z.infer<typeof pair> | undefined;
    }
  | { kind: 'drawing'; elements: DrawingDraft['elements'] };
const record = z.object({ expires: z.number(), frozen: z.boolean(), work: workSchema });
const prefix = 'stage-work:';
const lifetime = 48 * 60 * 60 * 1000;
const sealPrefix = prefix + 'sealed:';

/** One local slot per authenticated player, room instance, task and acting seat. */
export function workScope(...parts: readonly (string | number | null)[]) {
  return prefix + encodeURIComponent(JSON.stringify(parts)) + ':';
}

const memory = new Map<string, z.output<typeof record>>();

function persist(key: string, work: LocalWork, frozen: boolean) {
  const value = { work, expires: Date.now() + lifetime, frozen };
  try {
    storage.set(key, JSON.stringify(value));
    memory.delete(key);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error;
    // Never reload the previous version as the final one after a quota failure.
    const warned = memory.has(key);
    memory.set(key, record.parse(value));
    storage.remove(key);
    if (warned) return;
    handleError(error, {
      logger: roomScreenLog,
      label: '保存本机作品',
      alertMessage: '本机空间不足，请保持页面打开直到收稿完成。',
    });
  }
}

function read(key: string) {
  const fallback = memory.get(key);
  const raw = fallback ? undefined : storage.getString(key);
  const saved = fallback ?? (raw === undefined ? null : record.parse(JSON.parse(raw)));
  if (saved && saved.expires <= Date.now()) {
    memory.delete(key);
    storage.remove(key);
    return null;
  }
  return saved;
}

function sealed(key: string) {
  const expiry = storage.getString(key);
  if (expiry === undefined) return false;
  if (Number(expiry) > Date.now()) return true;
  storage.remove(key);
  return false;
}

/** Wake a stale editor even if only another tab saw the room's collection snapshot. */
export function sealWork(key: string) {
  const marker = sealPrefix + key;
  if (sealed(marker)) return;
  try {
    storage.set(marker, Date.now() + lifetime);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'QuotaExceededError')) throw error;
    handleError(error, {
      logger: roomScreenLog,
      label: '同步本机锁稿状态',
      alertMessage: '空间不足，请关闭其他编辑页面并保持原页面打开。',
    });
  }
}

export function watchWorkSeal(key: string, onSeal: () => void) {
  const marker = prefixedStorageKey(sealPrefix + key);
  const onStorage = (event: StorageEvent) => {
    if (event.key === marker && event.newValue !== null) onSeal();
  };
  window.addEventListener('storage', onStorage);
  return () => window.removeEventListener('storage', onStorage);
}

/** Check after acquiring the editor lock, before mounting a new editor. */
export function isWorkFrozen(key: string) {
  return sealed(sealPrefix + key) || read(key)?.frozen === true;
}

export function removeWork(scope: string, seat: number) {
  memory.delete(scope + seat);
  storage.remove(scope + seat);
}

/** Missing is not blank. Freeze before the first network attempt, including after refresh. */
export function frozenWork(scope: string, seat: number): LocalWork | null {
  const key = scope + seat;
  const saved = read(key);
  if (!saved) return null;
  if (!saved.frozen) persist(key, saved.work, true);
  return saved.work;
}

/** Open only while creation is allowed. A new slot records an explicitly empty editor. */
export function openLocalWork(scope: string, seat: number, empty: LocalWork, allowEmpty = true) {
  const key = scope + seat;
  const saved = read(key);
  const initial = saved?.work ?? empty;
  if (initial.kind !== empty.kind) throw new Error('Wrong local work kind');
  return {
    initial,
    start(this: void) {
      for (const oldKey of storage.keys(prefix)) {
        if (oldKey.startsWith(sealPrefix)) sealed(oldKey);
        else read(oldKey);
      }
      for (const [id, item] of memory) if (item.expires <= Date.now()) memory.delete(id);
      if (allowEmpty && !saved && !read(key)) persist(key, empty, false);
    },
    save(work: LocalWork) {
      if (read(key)?.frozen) throw new Error('Cannot edit a frozen submission');
      persist(key, work, false);
    },
  };
}
