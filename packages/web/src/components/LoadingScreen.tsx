import './LoadingScreen.css';

import { useId } from 'react';

import { AppIcon } from '@/components/AppIcon';
import { Button } from '@/components/Button';
import { IndeterminateProgressBar } from '@/components/IndeterminateProgressBar';
import type { KeySpec } from '@/components/keyPress';
import { TESTIDS } from '@/testids';

/**
 * How the failure recovers, at most one way: 重试 re-runs the load in place; 重新加载 reloads the
 * document, for a load whose failure stays cached for the page's lifetime (`cacheLoad`), where
 * re-entering the page fails the same way. A route error boundary that shows it also recovers any
 * other render error it catches by the same reload.
 */
type LoadingScreenRecovery =
  | {
      /** 重试: a key bound to its retry (keyPress.ts), busy while an async retry runs. */
      readonly retryKey?: KeySpec;
      readonly onReload?: never;
    }
  | {
      readonly retryKey?: never;
      /**
       * 重新加载: an open key; the caller logs why and reloads the document, so the key has no
       * in-flight state of its own.
       */
      readonly onReload: () => void;
    };

/**
 * Full-screen loading state under the pulsing app icon: the message (default 加载中) over a
 * sweeping bar; with `error` it shows the error and the recovery actions the caller provides
 * (重试 or 重新加载, and 返回首页).
 */
export function LoadingScreen({
  message = '加载中',
  error,
  retryKey,
  onReload,
  onBack,
}: {
  readonly message?: string;
  readonly error?: string;
  readonly onBack?: () => void;
} & LoadingScreenRecovery) {
  const messageId = useId();
  return (
    <main
      className="loading-screen"
      data-boot-pending={error === undefined ? '' : undefined}
      aria-busy={error === undefined}
      data-testid={TESTIDS.loadingScreen}
    >
      <div className="loading-screen-mark">
        <AppIcon className="loading-screen-icon" />
      </div>
      {error === undefined ? (
        <>
          {/* Not a live region (a transitional state is not announced): the bar is the loading
              state's progress bar, named by this message. */}
          <p id={messageId} className="loading-screen-message">
            {message}
          </p>
          <div className="loading-screen-progress">
            <IndeterminateProgressBar labelledBy={messageId} />
          </div>
        </>
      ) : (
        <>
          <p className="loading-screen-error" role="alert">
            {error}
          </p>
          <div className="loading-screen-actions">
            {retryKey !== undefined && <Button {...retryKey}>重试</Button>}
            {onReload !== undefined && <Button onClick={onReload}>重新加载</Button>}
            {onBack !== undefined && (
              <Button variant="outline" onClick={onBack}>
                返回首页
              </Button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
