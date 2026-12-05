/**
 * IdentityRevealDialog: the two entrances, the unskippable first reveal, the key's unlock by its
 * own entrance keyframe (also under reduced motion), the busy key, the shared exit, the three card
 * faces and the logs.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';

import { TESTIDS } from '@/testids';

import { IdentityRevealDialog, type RevealFace } from '../IdentityRevealDialog';
import { REVEAL_INK_EDGES } from '../revealAssets';

const logs = vi.hoisted(() => ({
  revealInfo: vi.fn<(message: string, fields: Record<string, number | string>) => void>(),
  assetWarn: vi.fn<(message: string, fields: Record<string, string>) => void>(),
}));

vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>();
  return {
    ...actual,
    log: {
      ...actual.log,
      extend: (module: string) =>
        module === 'IdentityReveal'
          ? { ...actual.log.extend(module), info: logs.revealInfo }
          : actual.log.extend(module),
    },
    assetLog: { ...actual.assetLog, warn: logs.assetWarn },
  };
});

const PORTRAIT = { gameType: 'werewolf', roleId: 'seer', url: '/portrait/seer.webp' } as const;

const ART = {
  lineart: { gameType: 'werewolf', assetId: 'seer', url: '/lineart/seer.webp' },
  background: { gameType: 'werewolf', assetId: 'god', url: '/bg/god.webp' },
} as const;

const ROLE = {
  name: '预言家',
  description: [{ label: '主动技能', content: '每晚可查验一名玩家的阵营', tone: 'default' }],
} as const;

const TEST_IDS = { dialog: 'role-card-modal', name: 'role-card-name' } as const;

type Props = ComponentProps<typeof IdentityRevealDialog>;

function props(overrides: Partial<Props> = {}): Props {
  return {
    open: true,
    entrance: 'first',
    role: ROLE,
    art: ART,
    face: {
      kind: 'role',
      portrait: PORTRAIT,
      details: [{ label: '阵营', value: '好人阵营 · 神职', valueTestId: null }],
      news: null,
    },
    gameType: 'werewolf',
    seat: 4,
    acknowledgeBlocked: false,
    onAcknowledge: vi.fn(),
    onExitComplete: vi.fn(),
    testIds: TEST_IDS,
    ...overrides,
  };
}

function confirmKey(): HTMLElement {
  return screen.getByTestId(TESTIDS.roleCardConfirmButton);
}

/** The key's wrapper, whose own entrance keyframe ends at confirmEnabled. */
function confirmEntrance(): HTMLElement {
  const wrapper = confirmKey().closest('.identity-reveal-confirm');
  if (!(wrapper instanceof HTMLElement)) throw new Error('Missing the confirm key wrapper');
  return wrapper;
}

/**
 * Ends the key's entrance keyframe. jsdom has no AnimationEvent, so React DOM listens for the
 * prefixed `webkitAnimationEnd` there (a browser sends `animationend`, which React maps itself).
 */
function endAnimation(element: HTMLElement) {
  fireEvent(element, new Event('webkitAnimationEnd', { bubbles: true }));
}

/** Waits for the first entrance's art decode (test/setup.ts resolves every decode). */
async function waitForReady() {
  await waitFor(() =>
    expect(document.querySelector('.identity-reveal-scene')).toHaveAttribute('data-ready', 'true'),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  logs.revealInfo.mockReset();
  logs.assetWarn.mockReset();
});

describe('first entrance', () => {
  it('keeps 「知道了」 aria-disabled and ignores presses until its entrance keyframe ends', async () => {
    const onAcknowledge = vi.fn();
    render(<IdentityRevealDialog {...props({ onAcknowledge })} />);
    await waitForReady();

    expect(confirmKey()).toHaveAttribute('aria-disabled', 'true');
    expect(confirmKey()).not.toBeDisabled();
    fireEvent.click(confirmKey());
    expect(onAcknowledge).not.toHaveBeenCalled();

    endAnimation(confirmEntrance());
    expect(confirmKey()).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(confirmKey());
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });

  it('does not unlock on an animation that ends inside the key', async () => {
    render(<IdentityRevealDialog {...props()} />);
    await waitForReady();
    endAnimation(confirmKey());
    expect(confirmKey()).toHaveAttribute('aria-disabled', 'true');
  });

  it('unlocks the same way under reduced motion: the reduce fade ends on the same wrapper', async () => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string): MediaQueryList => ({
      matches: query.includes('reduce'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    const onAcknowledge = vi.fn();
    render(<IdentityRevealDialog {...props({ onAcknowledge })} />);
    await waitForReady();
    endAnimation(confirmEntrance());
    fireEvent.click(confirmKey());
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });

  it('cannot be skipped: Escape and a press outside do not close it', async () => {
    const user = userEvent.setup();
    const onAcknowledge = vi.fn();
    render(<IdentityRevealDialog {...props({ onAcknowledge })} />);
    await waitForReady();

    await user.keyboard('{Escape}');
    const backdrop = document.querySelector('.app-dialog-backdrop');
    if (!(backdrop instanceof HTMLElement)) throw new Error('Missing the reveal backdrop');
    fireEvent.pointerDown(backdrop);
    fireEvent.click(backdrop);

    expect(screen.getByTestId(TEST_IDS.dialog)).toHaveAttribute('data-state', 'open');
    expect(onAcknowledge).not.toHaveBeenCalled();
  });

  it('waits for the art to decode before it plays', async () => {
    let finishDecode: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      finishDecode = resolve;
    });
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockReturnValue(pending);
    render(<IdentityRevealDialog {...props()} />);
    const scene = document.querySelector('.identity-reveal-scene');
    const skillBox = document.querySelector('.identity-skill-box');
    expect(scene).toHaveAttribute('data-ready', 'false');
    expect(skillBox).toHaveAttribute('data-entrance', 'still');
    // The ink's masks first paint with their pictures decoded (see IdentityRevealInk).
    expect(document.querySelector('.identity-reveal-ink-art')).toBeNull();

    await act(async () => {
      finishDecode();
      await pending;
    });
    expect(scene).toHaveAttribute('data-ready', 'true');
    expect(skillBox).toHaveAttribute('data-entrance', 'play');
    expect(document.querySelector('.identity-reveal-ink-art')).not.toBeNull();
  });

  it('draws the line art through the baked frayed discs, masks with ids of its own', async () => {
    render(
      <>
        <IdentityRevealDialog {...props()} />
        <IdentityRevealDialog {...props()} />
      </>,
    );
    await waitForReady();
    const layers = Array.from(document.querySelectorAll('.identity-reveal-ink-art'));
    expect(layers).toHaveLength(2);
    const ids = layers.flatMap((layer) =>
      Array.from(layer.querySelectorAll('mask')).map((element) => element.id),
    );
    expect(new Set(ids).size).toBe(ids.length);
    for (const layer of layers) {
      expect(layer.querySelector('.identity-reveal-lineart-mask image')).toHaveAttribute(
        'href',
        '/lineart/seer.webp',
      );
      expect(layer.querySelector('.identity-reveal-bloom-dot')).toHaveAttribute(
        'href',
        REVEAL_INK_EDGES.bloom.url,
      );
      expect(layer.querySelector('.identity-reveal-flood-hole')).toHaveAttribute(
        'href',
        REVEAL_INK_EDGES.hole.url,
      );
      // A live SVG filter on the screen-sized discs was not painted by iOS WebKit at DPR 3.
      expect(layer.querySelector('filter')).toBeNull();
      for (const user of layer.querySelectorAll('[mask]')) {
        const reference = user.getAttribute('mask');
        const target = reference?.match(/^url\(#(.+)\)$/)?.[1];
        expect(target).toBeDefined();
        expect(layer.querySelector(`[id="${target}"]`)).not.toBeNull();
      }
    }
  });

  it('deals the card from a deck on its own row, drawn beneath it', async () => {
    render(<IdentityRevealDialog {...props()} />);
    await waitForReady();
    const deck = document.querySelector('.identity-reveal-deck');
    const card = document.querySelector('.identity-reveal-card');
    expect(deck?.parentElement).toHaveClass('identity-reveal-top');
    expect(card?.parentElement).toBe(deck?.parentElement);
    expect(deck?.nextElementSibling).toBe(card);
  });

  it('logs the wait with its context when the art is not decoded yet', async () => {
    const info = logs.revealInfo;
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    render(<IdentityRevealDialog {...props()} />);
    await waitForReady();

    expect(info).toHaveBeenCalledWith('开牌等待图片解码', {
      gameType: 'werewolf',
      assetId: 'seer',
      kind: 'lineart',
      url: '/lineart/seer.webp',
      entrance: 'first',
    });
    expect(info).toHaveBeenCalledWith('开牌等待图片解码', {
      gameType: 'werewolf',
      assetId: 'god',
      kind: 'background',
      url: '/bg/god.webp',
      entrance: 'first',
    });
    expect(info).toHaveBeenCalledWith('开牌等待图片解码', {
      gameType: 'werewolf',
      assetId: 'seer',
      kind: 'portrait',
      url: '/portrait/seer.webp',
      entrance: 'first',
    });
  });

  it('notes a failed card portrait without a second warning and still plays', async () => {
    const info = logs.revealInfo;
    const warn = logs.assetWarn;
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (
      this: HTMLImageElement,
    ) {
      return this.src.endsWith('/portrait/seer.webp')
        ? Promise.reject(new Error('EncodingError'))
        : Promise.resolve();
    });
    render(<IdentityRevealDialog {...props()} />);
    await waitForReady();

    expect(info).toHaveBeenCalledWith('开牌卡面立绘未解码，照常开牌', {
      gameType: 'werewolf',
      assetId: 'seer',
      kind: 'portrait',
      url: '/portrait/seer.webp',
      entrance: 'first',
      error: 'EncodingError',
    });
    expect(warn).not.toHaveBeenCalledWith('开牌图片加载失败', expect.anything());
  });

  it('logs a failed image with every field and still plays', async () => {
    const warn = logs.assetWarn;
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (
      this: HTMLImageElement,
    ) {
      return this.src.endsWith('/bg/god.webp')
        ? Promise.reject(new Error('EncodingError'))
        : Promise.resolve();
    });
    render(<IdentityRevealDialog {...props()} />);
    await waitForReady();

    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith('开牌图片加载失败', {
      gameType: 'werewolf',
      assetId: 'god',
      kind: 'background',
      url: '/bg/god.webp',
      entrance: 'first',
      error: 'EncodingError',
    });
  });

  it('logs a first reveal closed before 「知道了」 with the seat and the elapsed time', async () => {
    const info = logs.revealInfo;
    const { rerender } = render(<IdentityRevealDialog {...props()} />);
    await waitForReady();
    info.mockClear();

    rerender(<IdentityRevealDialog {...props({ open: false })} />);
    expect(info).toHaveBeenCalledOnce();
    expect(info.mock.calls[0]?.[0]).toBe('首次开牌在确认前关闭');
    const fields = info.mock.calls[0]?.[1];
    expect(Object.keys(fields ?? {}).sort()).toEqual(['elapsedMs', 'gameType', 'seat']);
    expect(fields?.gameType).toBe('werewolf');
    expect(fields?.seat).toBe(4);
    expect(fields?.elapsedMs).toEqual(expect.any(Number));
    await waitFor(() => expect(screen.queryByTestId(TEST_IDS.dialog)).toBeNull());
  });

  it('does not log the close after 「知道了」', async () => {
    const info = logs.revealInfo;
    const { rerender } = render(<IdentityRevealDialog {...props()} />);
    await waitForReady();
    endAnimation(confirmEntrance());
    fireEvent.click(confirmKey());
    info.mockClear();

    rerender(<IdentityRevealDialog {...props({ open: false })} />);
    expect(info).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId(TEST_IDS.dialog)).toBeNull());
  });
});

describe('review entrance', () => {
  it('works at once', () => {
    const onAcknowledge = vi.fn();
    render(<IdentityRevealDialog {...props({ entrance: 'review', onAcknowledge })} />);
    expect(confirmKey()).toHaveAttribute('aria-disabled', 'false');
    fireEvent.click(confirmKey());
    expect(onAcknowledge).toHaveBeenCalledOnce();
  });

  it('renders the same dwell frame as first, differing only in its entrance attributes', async () => {
    const { unmount } = render(<IdentityRevealDialog {...props()} />);
    await waitForReady();
    endAnimation(confirmEntrance());
    const first = screen.getByTestId(TEST_IDS.dialog).innerHTML;
    unmount();

    render(<IdentityRevealDialog {...props({ entrance: 'review' })} />);
    const review = screen.getByTestId(TEST_IDS.dialog).innerHTML;
    // React's generated ids (Ark's dialog parts, the ink's masks) differ per mount.
    const normalise = (html: string) => html.replaceAll(/_r_\w+_/g, 'id');
    expect(
      normalise(review)
        .replace('data-entrance="review"', 'data-entrance="first"')
        .replace('data-entrance="still"', 'data-entrance="play"'),
    ).toBe(normalise(first));
  });

  it('does not log a close before 「知道了」', async () => {
    const info = logs.revealInfo;
    const { rerender } = render(<IdentityRevealDialog {...props({ entrance: 'review' })} />);
    rerender(<IdentityRevealDialog {...props({ entrance: 'review', open: false })} />);
    expect(info).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId(TEST_IDS.dialog)).toBeNull());
  });
});

describe('acknowledging', () => {
  it('keeps the card and shows the busy key while the view is recorded', () => {
    render(<IdentityRevealDialog {...props({ entrance: 'review', acknowledgeBlocked: true })} />);
    expect(screen.getByTestId(TEST_IDS.dialog)).toHaveAttribute('data-state', 'open');
    expect(confirmKey()).toHaveAttribute('aria-disabled', 'true');
    expect(confirmKey()).toHaveAttribute('aria-busy', 'true');
  });

  it('keeps focus on the busy key and ignores its presses', () => {
    const onAcknowledge = vi.fn();
    render(
      <IdentityRevealDialog
        {...props({ entrance: 'review', acknowledgeBlocked: true, onAcknowledge })}
      />,
    );
    expect(confirmKey()).toBeEnabled();
    confirmKey().focus();
    expect(confirmKey()).toHaveFocus();
    fireEvent.click(confirmKey());
    expect(onAcknowledge).not.toHaveBeenCalled();
    expect(confirmKey()).toHaveFocus();
  });

  it('leaves through the shared pop-exit surface', async () => {
    const onExitComplete = vi.fn();
    const { rerender } = render(
      <IdentityRevealDialog {...props({ entrance: 'review', onExitComplete })} />,
    );
    const content = screen.getByTestId(TEST_IDS.dialog);
    expect(content).toHaveAttribute('data-motion', 'pop-exit');

    rerender(
      <IdentityRevealDialog {...props({ entrance: 'review', onExitComplete, open: false })} />,
    );
    await waitFor(() => expect(screen.queryByTestId(TEST_IDS.dialog)).toBeNull());
    expect(content).toHaveAttribute('data-state', 'closed');
    expect(content).toHaveAttribute('data-motion', 'pop-exit');
    expect(onExitComplete).toHaveBeenCalledOnce();
  });
});

describe('faces', () => {
  function infoText(): string[] {
    return Array.from(document.querySelectorAll('.identity-reveal-info-row')).map(
      (row) => row.textContent ?? '',
    );
  }

  it('a role card: the portrait, the role name on the plate and only the faction beside it', () => {
    render(<IdentityRevealDialog {...props({ entrance: 'review' })} />);
    expect(screen.getByTestId(TEST_IDS.name)).toHaveTextContent('预言家');
    expect(screen.getByRole('dialog', { name: '预言家' })).toBeInTheDocument();
    expect(document.querySelector('.role-portrait')).toHaveAttribute('src', '/portrait/seer.webp');
    expect(infoText()).toEqual(['阵营好人阵营 · 神职']);
    // The plate says the role: nothing else describes the dialog.
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription('');
  });

  it("a role card's news row follows its details and describes the dialog (the fibking word)", () => {
    const face: RevealFace = {
      kind: 'role',
      portrait: PORTRAIT,
      details: [{ label: '阵营', value: '好人阵营 · 神职', valueTestId: null }],
      news: { label: '本轮词语', value: '山谷', valueTestId: 'round-word' },
    };
    render(<IdentityRevealDialog {...props({ entrance: 'review', face })} />);
    expect(screen.getByRole('dialog', { name: '预言家' })).toHaveAccessibleDescription('山谷');
    expect(infoText()).toEqual(['阵营好人阵营 · 神职', '本轮词语山谷']);
    const word = screen.getByTestId('round-word');
    expect(word.tagName).toBe('DD');
    // Plain weight like any row (the approved v6 card): only the undercover word is emphasised.
    expect(word).toHaveAttribute('data-emphasis', 'plain');
  });

  it('a role card whose game declares no rows: the name on the plate and an empty left column', () => {
    render(
      <IdentityRevealDialog
        {...props({
          entrance: 'review',
          face: { kind: 'role', portrait: PORTRAIT, details: [], news: null },
        })}
      />,
    );
    expect(screen.getByTestId(TEST_IDS.name)).toHaveTextContent('预言家');
    expect(infoText()).toEqual([]);
  });

  it.each<[string, RevealFace, string, string, string[], string]>([
    [
      'the undercover word',
      { kind: 'undercoverWord', word: '咖啡', takeover: false },
      '你的词',
      '咖啡',
      ['身份?', '你的词咖啡'],
      '咖啡',
    ],
    [
      'a 16-character word',
      { kind: 'undercoverWord', word: '超大号珍珠奶茶加椰果去冰少糖套餐', takeover: false },
      '你的词',
      '超大号珍珠奶茶加椰果去冰少糖套餐',
      ['身份?', '你的词超大号珍珠奶茶加椰果去冰少糖套餐'],
      '超大号珍珠奶茶加椰果去冰少糖套餐',
    ],
    [
      'the blank',
      { kind: 'undercoverBlank', takeover: false },
      '你是白板',
      '你是白板',
      ['身份白板', '你的词你是白板'],
      '',
    ],
    [
      'a taken-over bot seat',
      { kind: 'undercoverWord', word: '咖啡', takeover: true },
      '你的词',
      '咖啡',
      ['身份?', '你的词咖啡', '接管提示正在接管 5 号 · 机器人'],
      '咖啡',
    ],
  ])(
    '%s: the plate names the card, the word sits in the left column with the handle and describes the dialog, no portrait',
    (_name, face, plate, word, rows, description) => {
      render(<IdentityRevealDialog {...props({ entrance: 'review', face })} />);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(plate);
      expect(screen.getByRole('heading', { level: 1 })).not.toHaveAttribute('data-testid');
      const handle = screen.getByTestId(TEST_IDS.name);
      expect(handle.tagName).toBe('DD');
      expect(handle).toHaveTextContent(word);
      expect(document.querySelector('.role-portrait')).toBeNull();
      expect(infoText()).toEqual(rows);
      // The plate is the dialog's name; a word the plate does not say is its description.
      expect(screen.getByRole('dialog')).toHaveAccessibleDescription(description);
    },
  );

  it('writes no faction or tone into the DOM', () => {
    const role = { ...ROLE, alignment: 'wolf' } as const;
    render(<IdentityRevealDialog {...props({ entrance: 'review', role })} />);
    const html = screen.getByTestId(TEST_IDS.dialog).outerHTML;
    expect(html).not.toMatch(/data-(alignment|faction|tone)=/);
    expect(html).not.toContain('wolf');
  });

  it('puts the given test ids on the dialog surface and the name plate', () => {
    render(
      <IdentityRevealDialog
        {...props({
          entrance: 'review',
          face: { kind: 'undercoverBlank', takeover: false },
          testIds: { dialog: 'undercover-word-modal', name: 'undercover-word' },
        })}
      />,
    );
    expect(screen.getByTestId('undercover-word-modal')).toHaveAttribute('role', 'dialog');
    expect(screen.getByTestId('undercover-word')).toHaveTextContent('你是白板');
  });
});
