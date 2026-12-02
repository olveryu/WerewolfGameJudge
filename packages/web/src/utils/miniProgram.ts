/**
 * WeChat mini-program web-view detection and the claim-login nonce.
 *
 * Detection uses the `miniProgram` user-agent token (WeChat 7.0.0+) or
 * `window.__wxjs_environment`.
 */

declare global {
  interface Window {
    __wxjs_environment?: string;
    wx?: {
      miniProgram?: {
        reLaunch(options: { url: string }): void;
      };
      previewImage?: (options: {
        current: string;
        urls: string[];
        success?: () => void;
        fail?: (error: { errMsg: string }) => void;
      }) => void;
    };
  }
}

const JSSDK_URL = 'https://res.wx.qq.com/open/js/jweixin-1.3.2.js';
const WX_AUTO_LOGIN_ATTEMPT_KEY = 'wx_auto_login_attempt_at';
const WX_AUTO_LOGIN_RETRY_DELAY_MS = 120_000;

let cachedIsMiniProgram: boolean | null = null;
let miniProgramSdkLoad: Promise<void> | null = null;

/** Whether the page runs inside a WeChat mini-program web-view. */
export function isMiniProgram(): boolean {
  cachedIsMiniProgram ??=
    /miniProgram/i.test(navigator.userAgent) || window.__wxjs_environment === 'miniprogram';
  return cachedIsMiniProgram;
}

/** Loads the WeChat JSSDK once and waits until its mini-program bridge is available. */
export function ensureMiniProgramSdk(): Promise<void> {
  if (window.wx?.miniProgram) return Promise.resolve();
  if (miniProgramSdkLoad !== null) return miniProgramSdkLoad;

  const script = document.createElement('script');
  script.src = JSSDK_URL;
  miniProgramSdkLoad = new Promise((resolve, reject) => {
    script.addEventListener(
      'load',
      () => {
        if (window.wx?.miniProgram) {
          miniProgramSdkLoad = null;
          resolve();
          return;
        }
        script.remove();
        miniProgramSdkLoad = null;
        reject(new Error('WeChat JSSDK loaded without the mini-program bridge'));
      },
      { once: true },
    );
    script.addEventListener(
      'error',
      () => {
        script.remove();
        miniProgramSdkLoad = null;
        reject(new Error('Failed to load the WeChat JSSDK'));
      },
      { once: true },
    );
    document.head.append(script);
  });
  return miniProgramSdkLoad;
}

/** Relaunches the mini-program at `url`; needs the JSSDK, which the entry loads inside it. */
function reLaunchMiniProgram(url: string): void {
  const bridge = window.wx?.miniProgram;
  if (!bridge) throw new Error('wx.miniProgram is unavailable: the WeChat JSSDK is not loaded');
  bridge.reLaunch({ url });
}

/** Reloads the mini-program home page so it runs `wx.login` again. */
export function wxReLaunch(): void {
  reLaunchMiniProgram('/pages/index/index');
}

const WX_CLAIM_NONCE_KEY = 'wx_claim_nonce';

/** Returns the stored claim nonce, creating one on first call. */
function getOrCreateClaimNonce(): string {
  const existing = localStorage.getItem(WX_CLAIM_NONCE_KEY);
  if (existing) return existing;
  const nonce = crypto.randomUUID();
  localStorage.setItem(WX_CLAIM_NONCE_KEY, nonce);
  return nonce;
}

/** Starts automatic login once per retry window, preventing failed claims from relaunching forever. */
export function beginAutomaticWechatLoginAttempt(): boolean {
  const lastAttemptAt = Number(localStorage.getItem(WX_AUTO_LOGIN_ATTEMPT_KEY));
  const elapsed = Date.now() - lastAttemptAt;
  if (
    Number.isSafeInteger(lastAttemptAt) &&
    lastAttemptAt > 0 &&
    elapsed >= 0 &&
    elapsed < WX_AUTO_LOGIN_RETRY_DELAY_MS
  ) {
    return false;
  }
  localStorage.setItem(WX_AUTO_LOGIN_ATTEMPT_KEY, String(Date.now()));
  return true;
}

/** Allows a fresh automatic attempt after a successful login or an explicit retry. */
export function clearAutomaticWechatLoginAttempt(): void {
  localStorage.removeItem(WX_AUTO_LOGIN_ATTEMPT_KEY);
}

/**
 * Relaunches the mini-program with a nonce and the current page; its native side logs in through
 * `/auth/wechat-claim` (wx.login + wx.request) before reopening that page.
 */
export function wxReLaunchWithNonce(nonce: string): void {
  const url = encodeURIComponent(window.location.href);
  reLaunchMiniProgram(`/pages/index/index?nonce=${encodeURIComponent(nonce)}&url=${url}`);
}

/** Waits for the native bridge before starting the existing claim flow. */
export async function relaunchWithWechatLogin(): Promise<void> {
  await ensureMiniProgramSdk();
  wxReLaunchWithNonce(getOrCreateClaimNonce());
}

/** Reads the claim nonce the mini-program login flow left behind. */
export function readClaimNonce(): string | null {
  return localStorage.getItem(WX_CLAIM_NONCE_KEY);
}

/** Clears the claim nonce after a successful claim. */
export function clearClaimNonce(): void {
  localStorage.removeItem(WX_CLAIM_NONCE_KEY);
}

/** Opens WeChat's image preview (long-press to save or forward) for public image URLs. */
export function wxPreviewImage(url: string, urls: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const previewImage = window.wx?.previewImage;
    if (!previewImage) {
      reject(new Error('wx.previewImage is unavailable: the WeChat JSSDK is not loaded'));
      return;
    }
    previewImage({
      current: url,
      urls: [...urls],
      success: () => resolve(),
      fail: (error) => reject(new Error(error.errMsg)),
    });
  });
}
