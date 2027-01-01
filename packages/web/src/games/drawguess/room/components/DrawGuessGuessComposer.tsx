/**
 * 猜词输入行：输入框 + 发送 + 2 秒客户端节流。
 *
 * 草稿由作画视图持有并受控：提交失败时草稿保留，只有服务端确认成功后
 * 作画视图才清空草稿。猜中锁定后本行退化为锁定条。
 */

import { useEffect, useState } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { SubmitKey } from '@/components/keyPress';
import { TextField } from '@/components/TextField';
import { SubmissionControls } from '@/features/room/components/SubmissionControls';
import { TESTIDS } from '@/testids';

const GUESS_THROTTLE_MS = 2000;
const TOO_FAST_HINT_MS = 1500;

interface DrawGuessGuessComposerProps {
  /** 受控草稿：作画视图持有，失败保留、成功清空。 */
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly isLocked: boolean;
  readonly canGuess: boolean;
  /** 提交命令并返回服务端是否受理；失败时不清空草稿。 */
  readonly onSubmitGuess: (text: string) => Promise<boolean>;
}

/** 猜词输入行；猜中锁定后显示锁定条，输入框置灰。 */
export function DrawGuessGuessComposer({
  draft,
  onDraftChange,
  isLocked,
  canGuess,
  onSubmitGuess,
}: DrawGuessGuessComposerProps) {
  const keys = useKeyGroup('猜词');
  // The 2-second client throttle and the too-fast hint, each as state plus a timer keyed on a
  // counter: every send restarts the cooldown, every throttled press restarts the hint.
  const [isCooling, setIsCooling] = useState(false);
  const [sendCount, setSendCount] = useState(0);
  const [isTooFast, setIsTooFast] = useState(false);
  const [tooFastCount, setTooFastCount] = useState(0);
  const [isShaking, setIsShaking] = useState(false);

  useEffect(() => {
    if (sendCount === 0) return;
    const timer = setTimeout(() => setIsCooling(false), GUESS_THROTTLE_MS);
    return () => clearTimeout(timer);
  }, [sendCount]);

  useEffect(() => {
    if (tooFastCount === 0) return;
    const timer = setTimeout(() => setIsTooFast(false), TOO_FAST_HINT_MS);
    return () => clearTimeout(timer);
  }, [tooFastCount]);

  const isInputDisabled = !canGuess;
  const trimmedDraft = draft.trim();
  const sendKey: SubmitKey = {
    key: 'send',
    label: '提交猜词',
    action: async () => {
      // Enter in an empty field: the disabled send key blocks implicit submission, this the rest.
      if (trimmedDraft.length === 0) return;
      if (isCooling) {
        // 客户端节流：超限只抖动提示，不发送命令。
        setIsTooFast(true);
        setTooFastCount((count) => count + 1);
        setIsShaking(true);
        return;
      }
      setIsCooling(true);
      setSendCount((count) => count + 1);
      const isAccepted = await onSubmitGuess(trimmedDraft);
      if (isAccepted) onDraftChange('');
    },
  };
  const send = keys.form(sendKey);

  if (isLocked) {
    return (
      <div
        className="drawguess-locked-bar"
        role="status"
        aria-label="已猜中，等待本轮结束"
        data-testid={TESTIDS.drawGuessGuessLockedBar}
      >
        已猜中，等待本轮结束
      </div>
    );
  }

  return (
    <KeyGroupProvider group={keys}>
      <form className="drawguess-composer" onSubmit={send.onSubmit}>
        <div
          className="drawguess-composer-row"
          data-shaking={isShaking ? '' : undefined}
          onAnimationEnd={() => setIsShaking(false)}
        >
          <SubmissionControls
            editing
            formAction={{ label: '发送', name: '发送猜词' }}
            remainingSeconds={null}
            busy={false}
            submitTestId={TESTIDS.drawGuessGuessSendButton}
            submitKey={sendKey}
            disabled={isInputDisabled || trimmedDraft.length === 0}
            inlineField={
              <TextField
                value={draft}
                onChange={(event) => onDraftChange(event.target.value)}
                placeholder="请用简体输入"
                disabled={isInputDisabled}
                maxLength={32}
                enterKeyHint="send"
                autoComplete="off"
                aria-label="猜词输入框"
                data-testid={TESTIDS.drawGuessGuessInput}
              />
            }
          />
        </div>
        {isTooFast && (
          <p className="drawguess-too-fast" role="status">
            慢一点
          </p>
        )}
      </form>
    </KeyGroupProvider>
  );
}
