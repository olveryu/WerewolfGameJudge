/** The card pack: opened by a tap or the keyboard, never skipped, announcing exactly what it dealt. */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { GachaCard, GachaOpenResponse } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';
import { gachaLog } from '@/utils/logger';

import { pickPackLook } from '../packLook';
import { PackReveal } from '../PackReveal';

vi.mock('@/scene/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: vi.fn() }));
vi.mock('../packSound', () => ({ playPackSound: vi.fn() }));

/** jsdom has no Web Animations or pointer capture: each animation is a handle that finishes at once. */
function stubAnimations() {
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.animate = vi.fn(
    () =>
      ({
        cancel: vi.fn(),
        finish: vi.fn(),
        finished: Promise.resolve(),
        onfinish: null,
      }) as unknown as Animation,
  );
}

function avatarOf(rarity: GachaCard['rarity']) {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === rarity);
  if (item === undefined) throw new Error(`no ${rarity} avatar`);
  return item;
}

function result(rarity: GachaCard['rarity'], extra: Partial<GachaCard> = {}) {
  const item = avatarOf(rarity);
  return {
    rarity,
    rewardType: item.type,
    rewardId: item.id,
    isNew: true,
    isDuplicate: false,
    isPityTriggered: false,
    shardsAwarded: 0,
    ...extra,
  } satisfies GachaCard;
}

const FIVE: readonly GachaCard[] = [
  result('common'),
  result('common', { isNew: false, isDuplicate: true, shardsAwarded: 5 }),
  result('rare', { isPityTriggered: true }),
  result('common'),
  result('common'),
];

function opened(cards: readonly GachaCard[] = FIVE, packType: 'normal' | 'golden' = 'normal') {
  return {
    packId: 'pack-1',
    packType,
    cards,
    totalShardsAwarded: 5,
    remaining: { normalPacks: 2, goldenPacks: 0 },
  } satisfies GachaOpenResponse;
}

let productUi: ClientProductUi;

beforeAll(async () => {
  productUi = await loadClientProductUi();
});

beforeEach(() => {
  stubAnimations();
  vi.mocked(usePrefersReducedMotion).mockReturnValue(true);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function pack(props: Partial<Parameters<typeof PackReveal>[0]> = {}) {
  return (
    <PackReveal
      open
      onExitComplete={vi.fn()}
      look={pickPackLook('normal')}
      chain={{ index: 0, size: 1 }}
      pack={opened()}
      reopened={false}
      productUi={productUi}
      onLanded={vi.fn()}
      onNext={vi.fn()}
      onTake={vi.fn()}
      {...props}
    />
  );
}

describe('PackReveal', () => {
  it('names the pack with its five cards and its floor', () => {
    const { unmount } = render(pack());
    expect(
      screen.getByRole('button', { name: '打开卡包：5 张，至少 1 张稀有以上' }),
    ).toBeInTheDocument();
    unmount();

    render(pack({ look: pickPackLook('golden'), pack: opened(FIVE, 'golden') }));
    expect(
      screen.getByRole('button', { name: '打开黄金卡包：5 张，至少 1 张史诗以上' }),
    ).toBeInTheDocument();
  });

  it('opens on a tap and lands the cards, each one labelled, announced once', async () => {
    const onLanded = vi.fn();
    const info = vi.spyOn(gachaLog, 'info');
    render(pack({ onLanded }));

    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));

    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(info).toHaveBeenCalledWith('pack opened', expect.objectContaining({ via: 'tap' }));
    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed');
    expect(screen.getAllByRole('img', { name: /，(新获得|已拥有)/ })).toHaveLength(5);
    expect(screen.getByText(/^开包完成，5 张卡已展开$/)).toBeInTheDocument();
    expect(screen.getByText('普通卡包 · 1 包 / 5 张')).toBeVisible();
    expect(screen.getByText('新获得', { exact: false, selector: 'p > span' })).toHaveTextContent(
      '新获得 4 件',
    );
    expect(screen.getByText(/碎片合计/)).toHaveTextContent('碎片合计 +5');
    expect(screen.getByRole('button', { name: '收下' })).toHaveFocus();
  });

  it('opens from a direct native click activation, logged as a non-pointer open', async () => {
    const onLanded = vi.fn();
    const info = vi.spyOn(gachaLog, 'info');
    render(pack({ onLanded }));

    fireEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));

    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(info).toHaveBeenCalledWith('pack opened', expect.objectContaining({ via: 'key' }));
  });

  it('opens from the keyboard, logged as a keyboard open', async () => {
    const onLanded = vi.fn();
    const info = vi.spyOn(gachaLog, 'info');
    render(pack({ onLanded }));

    screen.getByRole('button', { name: /^打开卡包/ }).focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(info).toHaveBeenCalledWith('pack opened', expect.objectContaining({ via: 'key' }));
  });

  it('drops the click that ends a drag, so a swipe off the tear band does not open the pack', async () => {
    vi.mocked(usePrefersReducedMotion).mockReturnValue(false);
    // jsdom lays everything out at 0 × 0; the pack is drawn from its box, so give it one.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 200, height: 300 }),
    );
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(200);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(300);
    const info = vi.spyOn(gachaLog, 'info');
    render(pack());
    const button = screen.getByRole('button', { name: /^打开卡包/ });

    // Pressed below the tear band (its top 26%) and swiped down: a drag that tears nothing.
    fireEvent.pointerDown(button, { button: 0, pointerId: 1, clientX: 100, clientY: 200 });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 100, clientY: 280 });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 100, clientY: 280 });
    fireEvent.click(button, { detail: 1 });

    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'sealed');
    expect(info).not.toHaveBeenCalledWith('pack opened', expect.anything());

    // The drop is for that one click: the next tap opens.
    fireEvent.pointerDown(button, { button: 0, pointerId: 2, clientX: 100, clientY: 200 });
    fireEvent.pointerUp(button, { pointerId: 2, clientX: 100, clientY: 200 });
    fireEvent.click(button, { detail: 1 });
    await waitFor(() =>
      expect(info).toHaveBeenCalledWith('pack opened', expect.objectContaining({ via: 'tap' })),
    );
    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).not.toHaveAttribute('data-stage', 'sealed');
  });

  it('marks only the pity card as 保底 and a duplicate with its shards', async () => {
    render(pack({ reopened: true }));

    const cards = screen.getAllByRole('img', { name: /，(新获得|已拥有)/ });
    const pity = cards.filter((card) => card.getAttribute('aria-label')?.includes('保底'));
    expect(pity).toHaveLength(1);
    expect(pity[0]?.getAttribute('aria-label')).toContain('稀有');
    expect(pity[0]).toHaveTextContent('稀有');
    expect(screen.getByText('碎片 +5')).toBeVisible();
    expect(
      cards.filter((card) => card.getAttribute('aria-label')?.includes('已拥有，碎片加 5')),
    ).toHaveLength(1);
  });

  it('has no skip, is torn before the pack is confirmed and lands once it is', async () => {
    const onLanded = vi.fn();
    const view = render(pack({ pack: null, onLanded }));

    expect(screen.queryByRole('button', { name: '跳过' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));
    expect(onLanded).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '收下' })).toBeNull();
    expect(screen.queryByRole('button', { name: '跳过' })).toBeNull();

    view.rerender(pack({ onLanded }));
    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '收下' })).toBeInTheDocument();
  });

  it('keeps the pack up until the draw is confirmed, then lets it close', async () => {
    const onTake = vi.fn();
    const view = render(pack({ pack: null, onTake }));

    await userEvent.keyboard('{Escape}');
    expect(onTake).not.toHaveBeenCalled();

    view.rerender(pack({ onTake }));
    await userEvent.keyboard('{Escape}');
    expect(onTake).toHaveBeenCalledTimes(1);
  });

  it('收下 closes the landed pack', async () => {
    const onTake = vi.fn();
    render(pack({ reopened: true, onTake }));

    await userEvent.click(screen.getByRole('button', { name: '收下' }));
    expect(onTake).toHaveBeenCalledTimes(1);
  });

  it('in a run, offers the next pack or taking the rest later, then the summary', async () => {
    const onNext = vi.fn();
    const onTake = vi.fn();
    const view = render(pack({ chain: { index: 0, size: 3 }, onNext, onTake }));
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));

    await userEvent.click(await screen.findByRole('button', { name: '下一包 · 剩 2' }));
    expect(onNext).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: '先收下，剩下的以后开' }));
    expect(onTake).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: '收下' })).toBeNull();

    view.unmount();
    render(pack({ chain: { index: 2, size: 3 }, onNext, onTake }));
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));
    await userEvent.click(await screen.findByRole('button', { name: '查看汇总' }));
    expect(onTake).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: /^下一包/ })).toBeNull();
  });

  it('shows a short run as dots and a long one as its line, readable either way', () => {
    const { unmount } = render(pack({ chain: { index: 1, size: 12 } }));
    expect(document.querySelectorAll('.pack-chain-dot')).toHaveLength(12);
    expect(screen.getByText('第 2 / 12 包')).toBeVisible();
    unmount();

    render(pack({ chain: { index: 6, size: 20 } }));
    expect(document.querySelector('.pack-chain-dots')).toBeNull();
    expect(screen.getByText('第 7 / 20 包')).toBeVisible();
    expect(screen.getByText('第 7 / 20 包').closest('[aria-hidden]')).toBeNull();
  });

  it('under reduced motion, fades each pack of a run in turn instead of dealing it', async () => {
    const onLanded = vi.fn();
    const { rerender } = render(pack({ chain: { index: 0, size: 2 }, onLanded }));
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));
    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));

    vi.mocked(Element.prototype.animate).mockClear();
    rerender(pack({ chain: { index: 1, size: 2 }, onLanded }));
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));
    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(2));

    const keyframes = vi.mocked(Element.prototype.animate).mock.calls.map(([frames]) => frames);
    const fadeIns = keyframes.filter(
      (frames) => JSON.stringify(frames) === JSON.stringify([{ opacity: 0 }, { opacity: 1 }]),
    );
    expect(fadeIns).toHaveLength(FIVE.length);
    expect(keyframes.every((frames) => !JSON.stringify(frames).includes('transform'))).toBe(true);
    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed');
  });

  it('shows the landed cards straight away when reopened', () => {
    const onLanded = vi.fn();
    render(pack({ reopened: true, onLanded }));

    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed');
    expect(screen.queryByRole('button', { name: /^打开卡包/ })).toBeNull();
  });

  it('keeps one dialog surface through a chain, so the next pack takes presses', async () => {
    const { rerender } = render(pack({ chain: { index: 0, size: 2 } }));
    const surface = screen.getByRole('dialog');
    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));
    await waitFor(() =>
      expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed'),
    );

    rerender(pack({ chain: { index: 1, size: 2 }, pack: null }));

    expect(screen.getByRole('dialog')).toBe(surface);
    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'sealed');
    expect(surface).toHaveStyle({ pointerEvents: 'auto' });
  });
});
