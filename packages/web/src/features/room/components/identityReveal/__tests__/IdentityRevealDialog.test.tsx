/**
 * IdentityRevealDialog: the three entrances (an introduction's keys, variant switch and glyph card
 * included), the unskippable first reveal, the key's unlock by its
 * own entrance keyframe (also under reduced motion), the busy key, the shared exit, the three card
 * faces and the logs.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, Profiler, type ReactNode } from 'react';

import { KeyGroupProvider, useKeyGroup } from '@/components/keyGroup';
import type { KeySpec } from '@/components/keyPress';
import { keyGroupWrapper } from '@/test-utils/keyGroup';
import { TESTIDS } from '@/testids';

import {
  IdentityRevealDialog,
  type IntroActions,
  NO_INTRO_ACTIONS,
  type RevealFace,
} from '../IdentityRevealDialog';
import { REVEAL_INK_EDGES } from '../revealAssets';

const logs = vi.hoisted(() => ({
  revealInfo: vi.fn<(message: string, fields: Record<string, number | string>) => void>(),
  revealError: vi.fn<(message: string, fields: Record<string, unknown>) => void>(),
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
          ? { ...actual.log.extend(module), info: logs.revealInfo, error: logs.revealError }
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

const FACTION = {
  kind: 'text',
  label: '阵营',
  value: '好人阵营 · 神职',
  valueTestId: null,
  emphasis: 'plain',
} as const;

/**
 * The own identity's props; `entrance`, `seat` and `acknowledgeKey` (an open key calling
 * `onAcknowledge` unless given) build its entry.
 */
function props({
  entrance = 'first',
  seat = 4,
  onAcknowledge = vi.fn(),
  acknowledgeKey = { onClick: onAcknowledge },
  ...overrides
}: Partial<Omit<Props, 'entry'>> & {
  readonly entrance?: 'first' | 'review';
  readonly seat?: number;
  readonly onAcknowledge?: () => void;
  readonly acknowledgeKey?: KeySpec;
} = {}): Props {
  return {
    open: true,
    entry: { kind: entrance, art: ART, seat, acknowledgeKey },
    role: ROLE,
    face: { kind: 'role', portrait: PORTRAIT, details: [FACTION], news: null },
    gameType: 'werewolf',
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

function infoText(): string[] {
  return Array.from(document.querySelectorAll('.identity-reveal-info-row')).map(
    (row) => row.textContent ?? '',
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  logs.revealInfo.mockReset();
  logs.revealError.mockReset();
  logs.assetWarn.mockReset();
});

/** 「知道了」 as the first view's submit key (the room records the view). */
const RECORD_KEY = {
  submit: { key: 'role.viewed', label: '查看身份', action: vi.fn(async () => undefined) },
} as const satisfies KeySpec;

/** A live key group around the card: its flight moves with the work it starts. */
function LiveGroup({ children }: { readonly children: ReactNode }) {
  return <KeyGroupProvider group={useKeyGroup('房间')}>{children}</KeyGroupProvider>;
}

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
    expect(deck?.parentElement).toHaveClass('identity-reveal-pile');
    expect(deck?.parentElement?.parentElement).toHaveClass('identity-reveal-top');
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
      name: '预言家',
      assetId: 'seer',
      kind: 'lineart',
      url: '/lineart/seer.webp',
      entrance: 'first',
    });
    expect(info).toHaveBeenCalledWith('开牌等待图片解码', {
      gameType: 'werewolf',
      name: '预言家',
      assetId: 'god',
      kind: 'background',
      url: '/bg/god.webp',
      entrance: 'first',
    });
    expect(info).toHaveBeenCalledWith('开牌等待图片解码', {
      gameType: 'werewolf',
      name: '预言家',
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

    expect(info).toHaveBeenCalledWith(
      '开牌卡面立绘未解码，照常开牌',
      {
        gameType: 'werewolf',
        name: '预言家',
        assetId: 'seer',
        kind: 'portrait',
        url: '/portrait/seer.webp',
        entrance: 'first',
      },
      expect.objectContaining({ message: 'EncodingError' }),
    );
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
    expect(warn).toHaveBeenCalledWith(
      '开牌图片加载失败',
      {
        gameType: 'werewolf',
        name: '预言家',
        assetId: 'god',
        kind: 'background',
        url: '/bg/god.webp',
        entrance: 'first',
      },
      expect.objectContaining({ message: 'EncodingError' }),
    );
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

  it('commits nothing when its decodes settle: a review is ready from the start', async () => {
    const pending: Array<() => void> = [];
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(
      () => new Promise<void>((resolve) => pending.push(resolve)),
    );
    const onRender = vi.fn();
    render(
      <Profiler id="review" onRender={onRender}>
        <IdentityRevealDialog {...props({ entrance: 'review' })} />
      </Profiler>,
    );
    // Let the dialog's own mount work (presence, focus frames) commit first.
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    await settle();
    expect(pending.length).toBeGreaterThan(0);
    const commits = onRender.mock.calls.length;

    for (const resolve of pending) resolve();
    await settle();

    expect(onRender).toHaveBeenCalledTimes(commits);
    expect(document.querySelector('.identity-reveal-scene')).toHaveAttribute('data-ready', 'true');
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
  it('keeps the card and shows the busy key while its own record runs', () => {
    render(
      <IdentityRevealDialog {...props({ entrance: 'review', acknowledgeKey: RECORD_KEY })} />,
      {
        wrapper: keyGroupWrapper({ inFlight: true, pendingKey: RECORD_KEY.submit.key }),
      },
    );
    expect(screen.getByTestId(TEST_IDS.dialog)).toHaveAttribute('data-state', 'open');
    expect(confirmKey()).toHaveAttribute('aria-disabled', 'true');
    expect(confirmKey()).toHaveAttribute('aria-busy', 'true');
  });

  it('keeps focus on the busy key and ignores its presses', () => {
    render(
      <IdentityRevealDialog {...props({ entrance: 'review', acknowledgeKey: RECORD_KEY })} />,
      {
        wrapper: keyGroupWrapper({ inFlight: true, pendingKey: RECORD_KEY.submit.key }),
      },
    );
    expect(confirmKey()).toBeEnabled();
    confirmKey().focus();
    expect(confirmKey()).toHaveFocus();
    fireEvent.click(confirmKey());
    expect(RECORD_KEY.submit.action).not.toHaveBeenCalled();
    expect(confirmKey()).toHaveFocus();
  });

  it('holds the key while another command of the room runs', () => {
    render(
      <IdentityRevealDialog {...props({ entrance: 'review', acknowledgeKey: RECORD_KEY })} />,
      {
        wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other-command' }),
      },
    );
    expect(confirmKey()).toBeDisabled();
    expect(confirmKey()).not.toHaveAttribute('aria-busy');
  });

  it('starts its record through the room group once, the card staying until it lands', async () => {
    const action = vi.fn(() => new Promise<void>(() => undefined));
    render(
      <IdentityRevealDialog
        {...props({
          entrance: 'review',
          acknowledgeKey: { submit: { key: 'role.viewed', label: '查看身份', action } },
        })}
      />,
      { wrapper: LiveGroup },
    );
    await userEvent.click(confirmKey());
    await userEvent.click(confirmKey());
    expect(action).toHaveBeenCalledOnce();
    expect(confirmKey()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId(TEST_IDS.dialog)).toHaveAttribute('data-state', 'open');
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
      details: [FACTION],
      news: {
        kind: 'text',
        label: '本轮词语',
        value: '山谷',
        valueTestId: 'round-word',
        emphasis: 'plain',
      },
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

  // Civilian, undercover and blank look the same to anyone glancing over: the title names no one.
  it.each<[string, RevealFace]>([
    ['a civilian or the undercover', { kind: 'undercoverWord', word: '咖啡', takeover: false }],
    ['the blank', { kind: 'undercoverBlank', takeover: false }],
  ])('titles the ink stage of %s the unknown identity', (_name, face) => {
    render(<IdentityRevealDialog {...props({ entrance: 'review', face })} />);
    expect(document.querySelector('.identity-reveal-title')).toHaveTextContent(/^？？？$/);
  });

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

describe('intro entrance (a role introduction)', () => {
  const BACKGROUND = { gameType: 'werewolf', assetId: 'god', url: '/bg/god.webp' } as const;

  function introProps(
    actions: IntroActions,
    overrides: Partial<Omit<Props, 'entry'>> & { readonly onClose?: () => void } = {},
  ): Props {
    const { onClose = vi.fn(), ...rest } = overrides;
    return {
      open: true,
      entry: { kind: 'intro', background: BACKGROUND, actions, onClose },
      role: ROLE,
      face: { kind: 'role', portrait: PORTRAIT, details: [FACTION], news: null },
      gameType: 'werewolf',
      onExitComplete: vi.fn(),
      testIds: TEST_IDS,
      ...rest,
    };
  }

  function keys(): HTMLButtonElement[] {
    return Array.from(
      document.querySelectorAll<HTMLButtonElement>('.identity-reveal-confirm button'),
    );
  }

  it('waits for its scene, then shows the dwell frame without the paper, line art or ink', async () => {
    const info = logs.revealInfo;
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(false);
    render(<IdentityRevealDialog {...introProps(NO_INTRO_ACTIONS)} />);
    const scene = document.querySelector('.identity-reveal-scene');
    expect(scene).toHaveAttribute('data-entrance', 'intro');
    await waitForReady();
    expect(info).toHaveBeenCalledWith('角色介绍等待图片解码', {
      gameType: 'werewolf',
      name: '预言家',
      assetId: 'god',
      kind: 'background',
      url: '/bg/god.webp',
      entrance: 'intro',
    });
    expect(info).toHaveBeenCalledWith('角色介绍等待图片解码', {
      gameType: 'werewolf',
      name: '预言家',
      assetId: 'seer',
      kind: 'portrait',
      url: '/portrait/seer.webp',
      entrance: 'intro',
    });
    // Only the scene and the portrait are decoded: an introduction has no line art and no ink.
    expect(info).toHaveBeenCalledTimes(2);
    expect(document.querySelector('.identity-reveal-paper')).toBeNull();
    expect(screen.queryByTestId(TESTIDS.roleCardConfirmButton)).toBeNull();
  });

  it('notes a failed portrait without a warning of its own and still shows the card', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(function (
      this: HTMLImageElement,
    ) {
      return this.src.endsWith('/portrait/seer.webp')
        ? Promise.reject(new Error('EncodingError'))
        : Promise.resolve();
    });
    render(<IdentityRevealDialog {...introProps(NO_INTRO_ACTIONS)} />);
    await waitForReady();

    expect(logs.revealInfo).toHaveBeenCalledWith(
      '角色介绍卡面立绘未解码，照常显示',
      {
        gameType: 'werewolf',
        name: '预言家',
        assetId: 'seer',
        kind: 'portrait',
        url: '/portrait/seer.webp',
        entrance: 'intro',
      },
      expect.objectContaining({ message: 'EncodingError' }),
    );
    expect(logs.assetWarn).not.toHaveBeenCalled();
  });

  it('waits again when its scene changes (a variant of another faction)', async () => {
    const { rerender } = render(<IdentityRevealDialog {...introProps(NO_INTRO_ACTIONS)} />);
    await waitForReady();

    // The new scene and the card's portrait decode again, held until the test settles them.
    const pending: Array<() => void> = [];
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockImplementation(
      () => new Promise<void>((resolve) => pending.push(resolve)),
    );
    const villager = {
      gameType: 'werewolf',
      assetId: 'villager',
      url: '/bg/villager.webp',
    } as const;
    rerender(
      <IdentityRevealDialog
        {...introProps(NO_INTRO_ACTIONS)}
        entry={{ kind: 'intro', background: villager, actions: NO_INTRO_ACTIONS, onClose: vi.fn() }}
      />,
    );
    const scene = document.querySelector('.identity-reveal-scene');
    expect(scene).toHaveAttribute('data-ready', 'false');
    expect(pending).toHaveLength(2);
    await act(async () => {
      for (const resolve of pending) resolve();
      await Promise.resolve();
    });
    await waitForReady();
  });

  it.each<[string, IntroActions, string[], string[]]>([
    ['no actions', NO_INTRO_ACTIONS, ['关闭'], ['stage-secondary']],
    [
      'the AI chat',
      { kind: 'ai', onAskAI: vi.fn() },
      ['关闭', 'AI 攻略'],
      ['stage-secondary', 'stage-secondary'],
    ],
    [
      'the config board key without a chat',
      { kind: 'board', onAskAI: null, selected: true, onToggle: vi.fn() },
      ['关闭', '移出板子'],
      ['stage-secondary', 'stage-primary'],
    ],
    [
      'the config board key with a chat',
      { kind: 'board', onAskAI: vi.fn(), selected: false, onToggle: vi.fn() },
      ['关闭', 'AI 攻略', '加入板子'],
      ['stage-secondary', 'stage-secondary', 'stage-primary'],
    ],
  ])(
    '%s: 关闭 first, outlined; the board key the one filled key',
    async (_name, actions, labels, variants) => {
      // The board key sits in the config page's key group (its draft freezes with it).
      render(<IdentityRevealDialog {...introProps(actions)} />, { wrapper: keyGroupWrapper() });
      await waitForReady();
      expect(keys().map((key) => key.textContent)).toEqual(labels);
      expect(keys().map((key) => key.dataset.variant)).toEqual(variants);
      expect(document.querySelector('.identity-reveal-confirm')).toHaveAttribute(
        'data-keys',
        String(labels.length),
      );
    },
  );

  it('closes on 关闭 and on Escape; the keys call their handlers', async () => {
    const onClose = vi.fn();
    const onAskAI = vi.fn();
    const onToggle = vi.fn();
    render(
      <IdentityRevealDialog
        {...introProps({ kind: 'board', onAskAI, selected: false, onToggle }, { onClose })}
      />,
      { wrapper: keyGroupWrapper() },
    );
    await userEvent.click(screen.getByRole('button', { name: 'AI 攻略' }));
    expect(onAskAI).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: '加入板子' }));
    expect(onToggle).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByTestId(TESTIDS.roleIntroCloseButton));
    expect(onClose).toHaveBeenCalledOnce();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('freezes the board key with the board draft while the screen has a request in flight', async () => {
    const onToggle = vi.fn();
    render(
      <IdentityRevealDialog
        {...introProps({ kind: 'board', onAskAI: null, selected: false, onToggle })}
      />,
      { wrapper: keyGroupWrapper({ inFlight: true, pendingKey: 'other-request' }) },
    );
    await waitForReady();
    const key = screen.getByRole('button', { name: '加入板子' });
    expect(key).toBeDisabled();
    expect(screen.getByRole('group', { name: '板子角色' })).toBeDisabled();
    await userEvent.click(key);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('switches a variant in the left column', async () => {
    const onSelect = vi.fn();
    const face: RevealFace = {
      kind: 'role',
      portrait: PORTRAIT,
      details: [
        FACTION,
        {
          kind: 'variant',
          label: '变体',
          options: [
            { id: 'witch', label: '女巫', testId: 'variant-witch' },
            { id: 'poisoner', label: '毒师', testId: 'variant-poisoner' },
          ],
          selectedId: 'witch',
          onSelect,
        },
      ],
      news: null,
    };
    render(<IdentityRevealDialog {...introProps(NO_INTRO_ACTIONS, { face })} />);
    expect(screen.getByTestId('variant-witch')).toHaveAttribute('data-state', 'checked');
    expect(screen.getByRole('radiogroup', { name: '变体' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('毒师'));
    expect(onSelect).toHaveBeenCalledWith('poisoner');
  });

  it.each<[string, readonly { id: string; label: string; testId: string }[], string]>([
    ['one option', [{ id: 'witch', label: '女巫', testId: 'variant-witch' }], 'witch'],
    [
      'three options',
      [
        { id: 'a', label: 'A', testId: 'variant-a' },
        { id: 'b', label: 'B', testId: 'variant-b' },
        { id: 'c', label: 'C', testId: 'variant-c' },
      ],
      'a',
    ],
    [
      'a selection outside the options',
      [
        { id: 'a', label: 'A', testId: 'variant-a' },
        { id: 'b', label: 'B', testId: 'variant-b' },
      ],
      'z',
    ],
  ])('throws and logs a variant switch with %s', (_name, options, selectedId) => {
    // React reports the render error; afterEach's restoreAllMocks restores console.error even
    // when an assertion below fails.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const face: RevealFace = {
      kind: 'role',
      portrait: PORTRAIT,
      details: [{ kind: 'variant', label: '变体', options, selectedId, onSelect: vi.fn() }],
      news: null,
    };
    expect(() =>
      render(<IdentityRevealDialog {...introProps(NO_INTRO_ACTIONS, { face })} />),
    ).toThrow('FAIL-FAST');
    expect(logs.revealError).toHaveBeenCalledWith(
      '变体切换不是恰好两个选项之一',
      expect.objectContaining({ gameType: 'werewolf', name: '预言家' }),
    );
  });

  it('a glyph card: the glyph on the face, the plate names the card, the news leads the column', async () => {
    const face: RevealFace = {
      kind: 'glyph',
      glyph: '观',
      plate: { kind: 'name' },
      news: {
        kind: 'text',
        label: '本轮词语',
        value: '山谷',
        valueTestId: 'round-word',
        emphasis: 'word',
      },
      details: [FACTION],
    };
    render(
      <IdentityRevealDialog
        {...introProps(NO_INTRO_ACTIONS, { face, role: { ...ROLE, name: '观战视角' } })}
      />,
    );
    await waitForReady();
    expect(document.querySelector('.identity-reveal-glyph')).toHaveTextContent('观');
    expect(document.querySelector('.role-portrait')).toBeNull();
    expect(screen.getByTestId(TEST_IDS.name)).toHaveTextContent('观战视角');
    expect(screen.getByTestId(TEST_IDS.name)).toHaveAttribute('data-face', 'word');
    expect(infoText()).toEqual(['本轮词语山谷', '阵营好人阵营 · 神职']);
    expect(screen.getByTestId('round-word')).toHaveAttribute('data-emphasis', 'word');
    expect(screen.getByRole('dialog', { name: '观战视角' })).toHaveAccessibleDescription('山谷');
  });
});
