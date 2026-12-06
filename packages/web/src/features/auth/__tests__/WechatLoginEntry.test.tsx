import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import {
  beginAutomaticWechatLoginAttempt,
  clearAutomaticWechatLoginAttempt,
  relaunchWithWechatLogin,
} from '@/utils/miniProgram';

import { WechatLoginEntry } from '../WechatLoginEntry';

vi.mock('@/utils/miniProgram', () => ({
  beginAutomaticWechatLoginAttempt: vi.fn(),
  clearAutomaticWechatLoginAttempt: vi.fn(),
  relaunchWithWechatLogin: vi.fn(),
}));

describe('WechatLoginEntry', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(beginAutomaticWechatLoginAttempt).mockReturnValue(true);
    vi.mocked(relaunchWithWechatLogin).mockResolvedValue();
  });

  it('automatically starts the native login flow when the entry appears', async () => {
    render(<WechatLoginEntry />);

    await waitFor(() => {
      expect(relaunchWithWechatLogin).toHaveBeenCalledOnce();
    });
  });

  it('offers a manual retry without restarting a recent automatic attempt', async () => {
    vi.mocked(beginAutomaticWechatLoginAttempt).mockReturnValue(false);
    render(<WechatLoginEntry />);

    expect(relaunchWithWechatLogin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '进入游戏' }));

    expect(clearAutomaticWechatLoginAttempt).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(relaunchWithWechatLogin).toHaveBeenCalledOnce();
    });
  });

  it('holds 进入游戏 while the automatic relaunch is in flight', async () => {
    let settle: () => void = () => undefined;
    vi.mocked(relaunchWithWechatLogin).mockReturnValue(
      new Promise<void>((resolve) => {
        settle = resolve;
      }),
    );
    render(<WechatLoginEntry />);
    const enter = screen.getByRole('button', { name: '进入游戏' });
    await waitFor(() => expect(enter).toBeDisabled());
    fireEvent.click(enter);
    expect(relaunchWithWechatLogin).toHaveBeenCalledOnce();
    settle();
    await waitFor(() => expect(enter).toBeEnabled());
  });

  it('keeps 进入游戏 busy and focused while its own relaunch runs, and does not relaunch twice', async () => {
    vi.mocked(beginAutomaticWechatLoginAttempt).mockReturnValue(false);
    vi.mocked(relaunchWithWechatLogin).mockReturnValue(new Promise<void>(() => undefined));
    render(<WechatLoginEntry />);
    const enter = screen.getByRole('button', { name: '进入游戏' });
    enter.focus();
    fireEvent.click(enter);
    await waitFor(() => expect(enter).toHaveAttribute('aria-busy', 'true'));
    expect(enter).toHaveFocus();
    fireEvent.click(enter);
    expect(relaunchWithWechatLogin).toHaveBeenCalledOnce();
  });
});
