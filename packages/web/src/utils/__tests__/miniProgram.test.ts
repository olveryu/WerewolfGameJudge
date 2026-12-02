import {
  beginAutomaticWechatLoginAttempt,
  ensureMiniProgramSdk,
  wxReLaunchWithNonce,
} from '../miniProgram';

describe('wxReLaunchWithNonce', () => {
  afterEach(() => {
    delete window.wx;
    window.history.replaceState(null, '', '/');
  });

  it.each(['/', '/room/1234?source=share%26invite#seat'])('preserves %s through login', (path) => {
    window.history.replaceState(null, '', path);
    const sharedUrl = window.location.href;
    const reLaunch = vi.fn<(options: { url: string }) => void>();
    window.wx = { miniProgram: { reLaunch } };

    wxReLaunchWithNonce('claim-nonce');

    expect(reLaunch).toHaveBeenCalledOnce();
    const call = reLaunch.mock.calls[0];
    if (!call) throw new Error('Mini-program was not relaunched');
    const launchUrl = new URL(call[0].url, window.location.origin);
    expect(launchUrl.pathname).toBe('/pages/index/index');
    expect(launchUrl.searchParams.get('nonce')).toBe('claim-nonce');
    expect(launchUrl.searchParams.get('url')).toBe(sharedUrl);
  });
});

describe('ensureMiniProgramSdk', () => {
  afterEach(() => {
    delete window.wx;
    document.head.querySelectorAll('script').forEach((script) => script.remove());
  });

  it('shares the pending JSSDK load and waits for the mini-program bridge', async () => {
    const firstLoad = ensureMiniProgramSdk();
    const secondLoad = ensureMiniProgramSdk();
    const script = document.head.querySelector('script');
    if (!script) throw new Error('WeChat JSSDK script was not added');

    expect(firstLoad).toBe(secondLoad);
    expect(script.getAttribute('src')).toBe('https://res.wx.qq.com/open/js/jweixin-1.3.2.js');

    window.wx = { miniProgram: { reLaunch: vi.fn() } };
    script.dispatchEvent(new Event('load'));

    await expect(firstLoad).resolves.toBeUndefined();
  });

  it('rejects when the JSSDK fails to load so the entry can offer a retry', async () => {
    const load = ensureMiniProgramSdk();
    const script = document.head.querySelector('script');
    if (!script) throw new Error('WeChat JSSDK script was not added');

    script.dispatchEvent(new Event('error'));

    await expect(load).rejects.toThrow('Failed to load the WeChat JSSDK');
    expect(script.isConnected).toBe(false);
  });
});

describe('beginAutomaticWechatLoginAttempt', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('prevents a failed claim from automatically relaunching until the retry window passes', () => {
    expect(beginAutomaticWechatLoginAttempt()).toBe(true);
    expect(beginAutomaticWechatLoginAttempt()).toBe(false);

    vi.advanceTimersByTime(120_000);

    expect(beginAutomaticWechatLoginAttempt()).toBe(true);
  });
});
