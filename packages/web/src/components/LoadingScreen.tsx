import './LoadingScreen.css';

import { Button } from '@/components/Button';
import { IndeterminateProgressBar } from '@/components/IndeterminateProgressBar';
import type { KeyPress } from '@/components/keyPress';

import appIconUrl from '../../../../assets/pwa/icon-192.png';

/**
 * Full-screen loading state under the pulsing app icon: the message (default 加载中) over a
 * sweeping bar; with `error` it shows the error and the recovery actions the caller provides
 * (重试 / 返回首页).
 */
export function LoadingScreen({
  message = '加载中',
  error,
  retryKey,
  onBack,
}: {
  readonly message?: string;
  readonly error?: string;
  /** 重试: a key bound to its retry (keyPress.ts), busy while an async retry runs. */
  readonly retryKey?: KeyPress;
  readonly onBack?: () => void;
}) {
  return (
    <main className="loading-screen" aria-busy={error === undefined}>
      {/* CORS mode like the share logo: the CDN omits `Vary: Origin`, so cached copies must match. */}
      <img className="loading-screen-icon" src={appIconUrl} alt="" crossOrigin="anonymous" />
      {error === undefined ? (
        <>
          <p className="loading-screen-message" role="status">
            {message}
          </p>
          <div className="loading-screen-progress">
            <IndeterminateProgressBar />
          </div>
        </>
      ) : (
        <>
          <p className="loading-screen-error" role="alert">
            {error}
          </p>
          <div className="loading-screen-actions">
            {retryKey !== undefined && <Button {...retryKey}>重试</Button>}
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
