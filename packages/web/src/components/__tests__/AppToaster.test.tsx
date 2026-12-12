import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { act, render } from '@testing-library/react';
import { toast as sonnerToast } from 'sonner';

import { AppToaster, toast } from '@/components/AppToaster';
import { REASON_TOAST_DURATION_MS } from '@/config/toastDuration';
import { contrast } from '@/test-utils/contrast';
import { TESTIDS } from '@/testids';
import { colors } from '@/theme/colors';

const sheet = readFileSync(join(import.meta.dirname, '..', 'AppToaster.css'), 'utf8');

/** The `--color-*` token a rule of the sheet sets for `property`. */
function colorOf(selector: string, property: 'color' | 'background'): string {
  const start = sheet.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`AppToaster.css has no rule ${selector}`);
  const body = sheet.slice(start, sheet.indexOf('}', start));
  const match = new RegExp(`\\n\\s*${property}: var\\(--color-([a-z-]+)\\);`).exec(body);
  if (match?.[1] === undefined) throw new Error(`${selector} sets no ${property} token`);
  const key = match[1].replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  if (!(key in colors)) throw new Error(`Unknown colour token --color-${match[1]}`);
  return colors[key as keyof typeof colors];
}

const CARD = ".app-toaster .app-toast[data-styled='true']";

describe('AppToaster theme contrast', () => {
  const surface = colorOf(CARD, 'background');

  it('keeps the title and the message at AA text contrast on the card', () => {
    expect(contrast(colorOf(CARD, 'color'), surface)).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(colorOf(`${CARD} .app-toast-description`, 'color'), surface),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps every type icon and the close key at AA contrast on the card', () => {
    for (const selector of [
      `${CARD} .app-toast-icon`,
      ".app-toaster .app-toast[data-type='success'] .app-toast-icon",
      ".app-toaster .app-toast[data-type='warning'] .app-toast-icon",
      ".app-toaster .app-toast[data-type='error'] .app-toast-icon",
      `${CARD} .app-toast-close`,
    ]) {
      expect(contrast(colorOf(selector, 'color'), surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('toast adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('holds an error toast for REASON_TOAST_DURATION_MS unless the caller sets a duration', () => {
    const error = vi.spyOn(sonnerToast, 'error').mockReturnValue(1);
    toast.error('保存失败', { description: '请稍后重试' });
    toast.error('保存失败', { duration: 1_000 });
    expect(error).toHaveBeenNthCalledWith(1, '保存失败', {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      description: '请稍后重试',
    });
    expect(error).toHaveBeenNthCalledWith(2, '保存失败', {
      testId: TESTIDS.toast,
      duration: 1_000,
    });
  });

  it('draws a notice in the neutral info tone for REASON_TOAST_DURATION_MS', () => {
    const info = vi.spyOn(sonnerToast, 'info').mockReturnValue(1);
    const error = vi.spyOn(sonnerToast, 'error').mockReturnValue(1);
    toast.notice('未解锁', { description: '提升等级后随机解锁' });
    expect(info).toHaveBeenCalledWith('未解锁', {
      testId: TESTIDS.toast,
      duration: REASON_TOAST_DURATION_MS,
      description: '提升等级后随机解锁',
    });
    expect(error).not.toHaveBeenCalled();
  });

  it('renders one live region as a direct child of the body, so an open modal leaves it audible', async () => {
    render(<AppToaster />);
    await act(async () => {
      toast.info('已复制');
      await Promise.resolve();
    });
    const regions = [...document.body.children].filter(
      (node) => node.getAttribute('aria-live') === 'polite',
    );
    expect(regions).toHaveLength(1);
    expect(regions[0]?.getAttribute('aria-label')).toMatch(/^通知/);
  });
});
