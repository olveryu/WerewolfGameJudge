/** Room route error element: a failed room load recovers by reloading the document. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';

import { RoomPageError } from '@/routes/room/RoomPage';
import { handleError } from '@/utils/errorPipeline';

vi.mock('@/utils/errorPipeline', () => ({ handleError: vi.fn() }));

function ThrowingRoom(): never {
  throw new Error('module init failed');
}

describe('RoomPageError', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports the failure and reloads the page from 重新加载', async () => {
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const router = createMemoryRouter(
      [{ path: '/room/:roomCode', Component: ThrowingRoom, ErrorBoundary: RoomPageError }],
      { initialEntries: ['/room/1234'] },
    );
    render(<RouterProvider router={router} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('房间加载失败');
    expect(screen.queryByRole('button', { name: '重试' })).not.toBeInTheDocument();
    expect(handleError).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'module init failed' }),
      expect.objectContaining({ label: '进入房间', feedback: false }),
    );
    await userEvent.click(screen.getByRole('button', { name: '重新加载' }));

    expect(reload).toHaveBeenCalledOnce();
  });
});
