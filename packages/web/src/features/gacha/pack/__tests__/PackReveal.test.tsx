/** The card pack: opened by a tap or the keyboard, skippable, and announcing exactly what it dealt. */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { DrawResultItem } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { usePrefersReducedMotion } from '@/scene/usePrefersReducedMotion';
import { TESTIDS } from '@/testids';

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

function avatarOf(rarity: DrawResultItem['rarity']) {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === rarity);
  if (item === undefined) throw new Error(`no ${rarity} avatar`);
  return item;
}

function result(rarity: DrawResultItem['rarity'], extra: Partial<DrawResultItem> = {}) {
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
  } satisfies DrawResultItem;
}

const FIVE: readonly DrawResultItem[] = [
  result('common'),
  result('common', { isNew: false, isDuplicate: true, shardsAwarded: 5 }),
  result('rare', { isPityTriggered: true }),
  result('common'),
  result('common'),
];

let productUi: ClientProductUi;

beforeAll(async () => {
  productUi = await loadClientProductUi();
});

beforeEach(() => {
  stubAnimations();
  vi.mocked(usePrefersReducedMotion).mockReturnValue(true);
});

function pack(props: Partial<Parameters<typeof PackReveal>[0]> = {}) {
  return (
    <PackReveal
      open
      onExitComplete={vi.fn()}
      pool="normal"
      count={5}
      results={FIVE}
      reopened={false}
      productUi={productUi}
      onLanded={vi.fn()}
      onClose={vi.fn()}
      {...props}
    />
  );
}

describe('PackReveal', () => {
  it('names a full pack with its pity promise and a short pack with its count alone', () => {
    const { unmount } = render(pack());
    expect(
      screen.getByRole('button', { name: '打开卡包：5 张，至少 1 张稀有以上' }),
    ).toBeInTheDocument();
    unmount();

    render(pack({ pool: 'golden', count: 3, results: FIVE.slice(0, 3) }));
    expect(screen.getByRole('button', { name: '打开黄金卡包：3 张' })).toBeInTheDocument();
  });

  it('opens on a tap and lands the cards, each one labelled, announced once', async () => {
    const onLanded = vi.fn();
    render(pack({ onLanded }));

    await userEvent.click(screen.getByRole('button', { name: /^打开卡包/ }));

    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed');
    expect(screen.getAllByRole('img', { name: /，(新获得|已拥有)/ })).toHaveLength(5);
    expect(screen.getByText(/^开包完成，5 张卡已展开$/)).toBeInTheDocument();
    // Focus moves in the landed commit's effect, after onLanded has already fired.
    await waitFor(() => expect(screen.getByRole('button', { name: '收下' })).toHaveFocus());
  });

  it('opens from the keyboard', async () => {
    const onLanded = vi.fn();
    render(pack({ onLanded }));

    screen.getByRole('button', { name: /^打开卡包/ }).focus();
    await userEvent.keyboard('{Enter}');

    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
  });

  it('marks only the pity card as 保底 and a duplicate with its shards', async () => {
    render(pack({ reopened: true }));

    const cards = screen.getAllByRole('img', { name: /，(新获得|已拥有)/ });
    const pity = cards.filter((card) => card.getAttribute('aria-label')?.includes('保底'));
    expect(pity).toHaveLength(1);
    expect(pity[0]?.getAttribute('aria-label')).toContain('稀有');
    expect(
      cards.filter((card) => card.getAttribute('aria-label')?.includes('已拥有，碎片加 5')),
    ).toHaveLength(1);
  });

  it('is torn before the draw returns and lands once the results arrive', async () => {
    vi.mocked(usePrefersReducedMotion).mockReturnValue(false);
    const onLanded = vi.fn();
    const view = render(pack({ results: null, onLanded }));

    await userEvent.click(screen.getByRole('button', { name: '跳过' }));
    expect(onLanded).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '收下' })).toBeNull();

    view.rerender(pack({ results: FIVE, onLanded }));
    await waitFor(() => expect(onLanded).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('button', { name: '收下' })).toBeInTheDocument();
  });

  it('keeps the pack up until the draw is confirmed, then lets it close', async () => {
    const onClose = vi.fn();
    const view = render(pack({ results: null, onClose }));

    await userEvent.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();

    view.rerender(pack({ results: FIVE, onClose }));
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('收下 closes the landed pack', async () => {
    const onClose = vi.fn();
    render(pack({ reopened: true, onClose }));

    await userEvent.click(screen.getByRole('button', { name: '收下' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows the landed cards straight away when reopened', () => {
    const onLanded = vi.fn();
    render(pack({ reopened: true, onLanded }));

    expect(screen.getByTestId(TESTIDS.gachaPackReveal)).toHaveAttribute('data-stage', 'landed');
    expect(screen.queryByRole('button', { name: /^打开卡包/ })).toBeNull();
  });
});
