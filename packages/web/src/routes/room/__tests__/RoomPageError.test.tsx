/** Room route error element: a failed room load recovers by reloading the document. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { RoomPageError } from '@/routes/room/RoomPage';
import { handleError } from '@/utils/errorPipeline';

vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

const { resolverInfo } = vi.hoisted(() => ({ resolverInfo: vi.fn() }));
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  // Only the room resolver's info is observed; every other logger is the real one.
  const extend = (module: string) => {
    const logger = actual.log.extend(module);
    return module === 'RoomResolver' ? { ...logger, info: resolverInfo } : logger;
  };
  return { ...actual, log: { ...actual.log, extend } };
});

const failure = new Error('module init failed');

function ThrowingRoom(): never {
  throw failure;
}

describe('RoomPageError', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resolverInfo.mockClear();
  });

  it('reports the failure, logs the reload, and reloads the page from 重新加载', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const router = createMemoryRouter(
      [{ path: '/room/:roomCode', Component: ThrowingRoom, ErrorBoundary: RoomPageError }],
      { initialEntries: ['/room/1234'] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('alert')).toHaveTextContent(/^房间加载失败$/);
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    expect(handleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'module init failed' }),
      expect.objectContaining({ label: '进入房间', feedback: false }),
    );
    expect(resolverInfo).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(resolverInfo).toHaveBeenCalledExactlyOnceWith(
      'reloading the page after the room failed to load',
      expect.objectContaining({ message: 'module init failed' }),
      {
        roomCode: '1234',
        path: '/room/1234',
        errorName: 'Error',
        errorMessage: 'module init failed',
        errorStack: failure.stack,
      },
    );
    expect(reload).toHaveBeenCalledOnce();
  });
});
