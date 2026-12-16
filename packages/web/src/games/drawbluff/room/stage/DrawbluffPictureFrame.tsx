import { Button } from '@/components/Button';
import { TESTIDS } from '@/testids';
import IconAlertCircleOutline from '~icons/ion/alert-circle-outline';

/** The current picture as the stage holds it: loading, loaded, gone from storage, or failed to load. */
export type DrawbluffPictureState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'loaded'; readonly uri: string }
  | { readonly kind: 'expired' }
  | { readonly kind: 'failed'; readonly retry: () => void };

/**
 * A 4:3 frame holding the drawing (never cropped) or, filling it on a muted ground, the loading
 * line, the expired notice or the failure with a retry key. The caller sizes the frame; `size`
 * picks the notice's text and key size (`sm` for the reveal thumbnail).
 */
export function DrawbluffPictureFrame({
  picture,
  alt,
  size,
}: {
  readonly picture: DrawbluffPictureState;
  readonly alt: string;
  readonly size: 'sm' | 'md';
}) {
  return (
    <div className="drawbluff-picture" data-state={picture.kind} data-size={size}>
      {picture.kind === 'loaded' ? (
        <img
          crossOrigin="anonymous"
          src={picture.uri}
          alt={alt}
          data-testid={TESTIDS.drawbluffPictureImage}
        />
      ) : picture.kind === 'loading' ? (
        <p role="status">正在加载画作…</p>
      ) : (
        <div role="alert" className="drawbluff-picture-problem">
          <IconAlertCircleOutline aria-hidden />
          <p>{picture.kind === 'expired' ? '画作已过期。' : '画作加载失败。'}</p>
          {picture.kind === 'failed' && (
            <Button
              variant="secondary"
              size={size}
              data-testid={TESTIDS.drawbluffPictureRetry}
              onClick={picture.retry}
            >
              重试
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
