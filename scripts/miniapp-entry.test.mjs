import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, test, vi } from 'vitest';

const entry = readFileSync(new URL('../miniapp/pages/index/index.js', import.meta.url), 'utf8');

function mount(options = {}) {
  const wx = {
    setKeepScreenOn: vi.fn(),
    onNetworkStatusChange: vi.fn(),
    offNetworkStatusChange: vi.fn(),
    getNetworkType: vi.fn(),
    login: vi.fn(),
    request: vi.fn(),
  };
  const Page = vi.fn();
  runInNewContext(entry, { Page, wx, console: { warn: vi.fn(), error: vi.fn() } });
  const page = Page.mock.calls[0][0];
  const opened = [];
  page.setData = (changes) => {
    Object.assign(page.data, changes);
    if (changes.url) opened.push(changes.url);
  };
  page.onLoad(options);
  return { page, wx, opened, change: wx.onNetworkStatusChange.mock.calls[0][0] };
}

test('recovery wins over late network checks and a retry opens the shared destination once', () => {
  const target = 'https://werewolfgamer.com/room/1234';
  const { page, wx, change, opened } = mount({ url: encodeURIComponent(target) });
  change({ isConnected: false });
  wx.getNetworkType.mock.calls[0][0].success({ networkType: 'wifi' });
  expect(page.data.status.title).toBe('暂时无法连接');
  expect(opened).toEqual([]);
  page.onRetry();
  change({ isConnected: true });
  wx.getNetworkType.mock.calls[1][0].success({ networkType: 'none' });
  expect(opened).toEqual([target]);
  page.onRetry();
  expect(wx.getNetworkType).toHaveBeenCalledTimes(2);
  page.onError();
  expect(page.data.url).toBe('');
  expect(page.data.status.title).toBe('页面加载失败');
  page.onRetry();
  wx.getNetworkType.mock.calls[2][0].success({ networkType: 'wifi' });
  expect(opened).toEqual([target, target]);
});

test('a failed retry check is distinct from being offline and allows another attempt', () => {
  const { page, wx, opened } = mount();
  wx.getNetworkType.mock.calls[0][0].success({ networkType: 'none' });
  page.onRetry();
  page.onRetry();
  expect(wx.getNetworkType).toHaveBeenCalledTimes(2);
  expect(page.data.status.title).toBe('正在检查网络…');
  wx.getNetworkType.mock.calls[1][0].fail();
  expect(page.data.status.title).toBe('无法检测网络状态');
  expect(opened).toEqual([]);
  page.onRetry();
  wx.getNetworkType.mock.calls[2][0].success({ networkType: 'wifi' });
  expect(opened).toHaveLength(1);
});

test('a pending one-time login is not restarted by connectivity changes or an offline retry', () => {
  const { page, wx, change, opened } = mount({ nonce: 'test' });
  wx.getNetworkType.mock.calls[0][0].success({ networkType: 'none' });
  page.onRetry();
  wx.getNetworkType.mock.calls[1][0].success({ networkType: 'wifi' });
  change({ isConnected: true });
  expect(page.data.status.title).toBe('网络已恢复');
  expect(wx.login).toHaveBeenCalledTimes(1);
  wx.login.mock.calls[0][0].success({ code: 'test' });
  change({ isConnected: false });
  wx.request.mock.calls[0][0].complete();
  expect(opened).toEqual([]);
  expect(page.data.status.retry).toBe(true);
  change({ isConnected: true });
  expect(opened).toHaveLength(1);
  expect(wx.login).toHaveBeenCalledTimes(1);
});

test('unloading disconnects this page and a late response cannot reopen it', () => {
  const { page, wx, change, opened } = mount();
  page.onUnload();
  expect(wx.offNetworkStatusChange).toHaveBeenCalledWith(change);
  wx.getNetworkType.mock.calls[0][0].success({ networkType: 'wifi' });
  expect(opened).toEqual([]);
});
