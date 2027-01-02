import './WorkCollection.css';

import { formatSeat } from '@game-judge/game-engine/platform/room/formatSeat';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { Button } from '@/components/Button';
import { useGroupHold } from '@/components/keyGroup';
import { SectionHeading } from '@/components/SectionHeading';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { confirmAction } from '../confirm';
import { commandSubmitKey } from '../model/commandSubmitKey';
import { frozenWork, type LocalWork, removeWork, sealWork } from '../services/localWork';

interface CollectionProps {
  scope: string;
  live?: boolean;
  selectWork?: (seat: number, work: LocalWork) => LocalWork | string;
  seats: readonly number[];
  received: readonly number[];
  mine: number | null;
  bots: readonly number[];
  upload: (seat: number, controlledSeat: number | null, work: LocalWork) => Promise<boolean>;
  skip: ((seat: number, actionKey: string) => Promise<boolean>) | null;
}

/** Only one command sequence at a time, including a host's controlled bot drawings. */
export function WorkCollection({
  scope,
  live = true,
  selectWork,
  seats,
  received,
  mine,
  bots,
  upload,
  skip,
}: CollectionProps) {
  const busy = useGroupHold('收稿', 'any');
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState<number[]>([]);
  const [missing, setMissing] = useState(new Map<number, string>());
  const inFlight = useRef<Promise<boolean> | null>(null);
  const pending = seats.filter((seat) => !received.includes(seat));
  const owned = seats.filter((seat) => seat === mine || bots.includes(seat));
  const deliver = useEffectEvent(async (seat: number): Promise<boolean | string> => {
    if (!pending.includes(seat)) return true;
    const saved = frozenWork(scope, seat);
    if (!saved) return '本机没有作品，请用原设备打开房间。无法找回时请房主确认跳过。';
    const work = selectWork ? selectWork(seat, saved) : saved;
    if (typeof work === 'string') return work;
    if (!live) return true;
    if (busy || inFlight.current) return false;
    try {
      inFlight.current = upload(seat, seat === mine ? null : seat, work);
      const ok = await inFlight.current;
      if (ok) removeWork(scope, seat);
      return ok;
    } finally {
      inFlight.current = null;
    }
  });
  const owners = owned.join(',');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const reasons = new Map<number, string>();
    let timer: number | undefined;
    const run = async (queue: number[], attempt: number) => {
      const remaining: number[] = [];
      for (const seat of queue) {
        if (signal.aborted) return;
        try {
          if (!navigator.locks) {
            reasons.set(seat, '当前页面无法安全读取作品，请在原设备的安全连接中打开。');
            continue;
          }
          sealWork(scope + seat);
          const result = await navigator.locks.request(scope + seat, { signal }, async () =>
            signal.aborted ? true : deliver(seat),
          );
          if (typeof result === 'string') reasons.set(seat, result);
          else if (!result) remaining.push(seat);
        } catch (error) {
          if (signal.aborted && error instanceof DOMException && error.name === 'AbortError')
            return;
          remaining.push(seat);
          handleError(error, {
            logger: roomScreenLog,
            label: '收稿',
            alertMessage: '作品尚未确认，请重试。',
          });
        }
      }
      if (signal.aborted) return;
      setMissing(new Map(reasons));
      setFailed(remaining);
      if (remaining.length && attempt < 3)
        timer = window.setTimeout(() => void run(remaining, attempt + 1), 1000 * 2 ** attempt);
    };
    timer = window.setTimeout(() => void run(owners ? owners.split(',').map(Number) : [], 0), 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [scope, owners, retry, live]);
  const unresolved = failed.filter((seat) => pending.includes(seat));
  return (
    <section className="work-collection" data-testid={TESTIDS.workCollection}>
      <SectionHeading tier="group">
        正在收稿 {received.length}/{seats.length}
      </SectionHeading>
      <p>已锁定编辑，等待房间确认。请保持页面打开。</p>
      {!live && <p>房间连接已断开，重连后自动补传。</p>}
      {pending.map((seat) => (
        <div key={seat}>
          {formatSeat(seat)} ·{' '}
          {missing.get(seat) ?? (unresolved.includes(seat) ? '上传未确认' : '待收稿')}
          {skip && (
            <Button
              variant="secondary"
              disabled={busy}
              submit={commandSubmitKey(
                `skip-${seat}`,
                `跳过${formatSeat(seat)}`,
                (key) => skip(seat, key),
                {
                  ask: (run) =>
                    confirmAction({
                      label: `跳过${formatSeat(seat)}本次作品？`,
                      body: '只跳过本次，迟到的作品不会再收取，不影响后续参与。',
                      tone: 'danger',
                      confirmText: '确认跳过',
                      onConfirm: run,
                    }),
                },
              )}
            >
              跳过{formatSeat(seat)}
            </Button>
          )}
        </div>
      ))}
      {live && unresolved.some((seat) => !missing.has(seat)) && (
        <Button disabled={busy} onClick={() => setRetry((value) => value + 1)}>
          重新上传
        </Button>
      )}
    </section>
  );
}
