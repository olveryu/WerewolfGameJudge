import { fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';

import { LoadingScreen } from '@/components/LoadingScreen';
import { keyGroupWrapper } from '@/test-utils/keyGroup';

describe('LoadingScreen', () => {
  it('names its progress bar 加载中 under the app icon when the caller gives no message', () => {
    render(<LoadingScreen />);

    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('presentation')).toHaveClass('loading-screen-icon');
    // The shared app icon, loaded in CORS mode like the brand mark and the share card's logo.
    expect(screen.getByRole('presentation')).toHaveAttribute('crossorigin', 'anonymous');
    expect(screen.getByRole('progressbar', { name: '加载中' })).not.toHaveAttribute(
      'aria-valuenow',
    );
    // A transitional state is not a live region.
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('names its progress bar with the caller message instead of the default', () => {
    render(<LoadingScreen message="正在加载音频" />);

    expect(screen.getByRole('progressbar', { name: '正在加载音频' })).toBeInTheDocument();
    expect(screen.queryByText('加载中')).not.toBeInTheDocument();
  });

  it('keeps the icon and offers retry and an outlined back action on error', () => {
    const handleRetry = vi.fn();
    const handleBack = vi.fn();
    render(
      <LoadingScreen error="加载失败" retryKey={{ onClick: handleRetry }} onBack={handleBack} />,
    );

    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByRole('presentation')).toHaveClass('loading-screen-icon');
    expect(screen.getByRole('alert')).toHaveTextContent('加载失败');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    const backButton = screen.getByRole('button', { name: '返回首页' });
    expect(backButton).toHaveAttribute('data-variant', 'outline');
    fireEvent.click(backButton);

    expect(handleRetry).toHaveBeenCalledOnce();
    expect(handleBack).toHaveBeenCalledOnce();
  });

  it('offers 重新加载 as the recovery when the caller reloads the page', () => {
    const handleReload = vi.fn();
    render(<LoadingScreen error="加载失败" onReload={handleReload} onBack={vi.fn()} />);

    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(handleReload).toHaveBeenCalledOnce();
  });

  it('cannot be given both recoveries', () => {
    // @ts-expect-error A failed load recovers one way: 重试 or 重新加载, never both.
    const both: ComponentProps<typeof LoadingScreen> = {
      error: '加载失败',
      retryKey: { onClick: vi.fn() },
      onReload: vi.fn(),
    };
    expect(both).toBeDefined();
  });

  it('draws a retry in flight as a busy key that keeps focus', () => {
    const handleRetry = vi.fn();
    render(
      <LoadingScreen
        error="加载失败"
        retryKey={{ submit: { key: 'retry', label: '重试', action: handleRetry } }}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'retry' }) },
    );
    const retry = screen.getByRole('button', { name: '重试' });
    expect(retry).toBeEnabled();
    expect(retry).toHaveAttribute('aria-busy', 'true');
    fireEvent.click(retry);
    expect(handleRetry).not.toHaveBeenCalled();
  });
});
