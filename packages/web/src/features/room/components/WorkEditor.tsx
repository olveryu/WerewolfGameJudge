import { type ReactNode, useLayoutEffect, useState } from 'react';

import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { isWorkFrozen, watchWorkSeal } from '../services/localWork';

/** Mount only after acquiring the slot so a successor reads the previous editor's last save. */
export function WorkEditor({ slot, children }: { slot: string; children: ReactNode }) {
  const [owner, setOwner] = useState<string | null>(null);
  const [sealed, setSealed] = useState(false);
  const [message, setMessage] = useState(
    '本次作品正在其他页面编辑。关闭该页面后，这里会自动接手。',
  );
  useLayoutEffect(() => {
    if (sealed || !navigator.locks) return;
    const controller = new AbortController();
    const unwatch = watchWorkSeal(slot, () => setSealed(true));
    const { signal } = controller;
    const release = () => controller.abort();
    window.addEventListener('pagehide', release);
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pageshow', restore);
    void navigator.locks
      .request(slot, { signal }, async () => {
        if (signal.aborted) return;
        if (isWorkFrozen(slot)) {
          setMessage('本次作品已锁定，请重新连接房间。');
          return;
        }
        setOwner(slot);
        await new Promise<void>((resolve) =>
          signal.addEventListener('abort', () => resolve(), { once: true }),
        );
      })
      .catch((error: unknown) => {
        if (signal.aborted && error instanceof DOMException && error.name === 'AbortError') return;
        setMessage('无法打开本机作品，请重新连接房间。');
        handleError(error, { logger: roomScreenLog, label: '打开本机作品' });
      });
    return () => {
      unwatch();
      window.removeEventListener('pagehide', release);
      window.removeEventListener('pageshow', restore);
      release();
    };
  }, [slot, sealed]);
  if (!navigator.locks)
    return <p>当前浏览器无法保护多页编辑，请使用支持页面锁的浏览器并通过安全连接打开。</p>;
  if (sealed) return <p>本次作品已锁定，请重新连接房间。</p>;
  return owner === slot ? children : <p>{message}</p>;
}
