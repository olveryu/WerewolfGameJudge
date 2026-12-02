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
});
