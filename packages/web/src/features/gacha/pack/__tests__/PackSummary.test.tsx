/** The run's summary (sample B3): the best two enlarged, the rest grouped by rarity, highest first. */
import { REWARD_POOL } from '@game-judge/game-engine/product/rewards';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { GachaCard } from '@/features/gacha/services/gachaApi';
import { loadClientProductUi } from '@/features/product/loadClientProductUi';
import type { ClientProductUi } from '@/features/product/model/ClientProductUi';
import { TESTIDS } from '@/testids';

import { PackSummary, summarize } from '../PackSummary';

function card(rarity: GachaCard['rarity'], extra: Partial<GachaCard> = {}): GachaCard {
  const item = REWARD_POOL.find((reward) => reward.type === 'avatar' && reward.rarity === rarity);
  if (item === undefined) throw new Error(`no ${rarity} avatar`);
  return {
    rarity,
    rewardType: item.type,
    rewardId: item.id,
    isNew: true,
    isDuplicate: false,
    isPityTriggered: false,
    shardsAwarded: 0,
    ...extra,
  };
}

const DUPLICATE = { isNew: false, isDuplicate: true } as const;

/** Three packs: one epic, two rares, twelve commons (four of them duplicates, 5 shards each). */
const RUN: readonly GachaCard[] = [
  card('rare'),
  ...Array.from({ length: 4 }, () => card('common')),
  card('epic'),
  ...Array.from({ length: 4 }, (_, index) =>
    index < 2 ? card('common', { ...DUPLICATE, shardsAwarded: 5 }) : card('common'),
  ),
  card('rare', { ...DUPLICATE, shardsAwarded: 25 }),
  ...Array.from({ length: 4 }, (_, index) =>
    index < 2 ? card('common', { ...DUPLICATE, shardsAwarded: 5 }) : card('common'),
  ),
];

let productUi: ClientProductUi;

beforeAll(async () => {
  productUi = await loadClientProductUi();
});

describe('summarize', () => {
  it('features the best two and groups the rest by rarity, highest first', () => {
    const { featured, rows } = summarize(RUN);
    expect(featured.map((c) => c.rarity)).toEqual(['epic', 'rare']);
    expect(rows.map((row) => [row.rarity, row.cards.length, row.newCount, row.shards])).toEqual([
      ['rare', 1, 0, 25],
      ['common', 12, 8, 20],
    ]);
  });

  it('fails fast on an empty run', () => {
    expect(() => summarize([])).toThrow('[FAIL-FAST]');
  });
});

describe('PackSummary', () => {
  function show() {
    const onTake = vi.fn();
    const onDress = vi.fn();
    render(
      <PackSummary
        open
        onExitComplete={vi.fn()}
        title="3 包 · 15 张"
        cards={RUN}
        productUi={productUi}
        onTake={onTake}
        onDress={onDress}
      />,
    );
    return { onTake, onDress, summary: screen.getByTestId(TESTIDS.gachaPackSummary) };
  }

  it('heads with the run and what it brought, and folds long rows', () => {
    const { summary } = show();
    expect(within(summary).getByRole('heading', { name: '3 包 · 15 张' })).toBeInTheDocument();
    expect(summary).toHaveTextContent('新获得 10 件 · 碎片 +45');
    const rows = within(summary).getAllByRole('listitem');
    expect(rows.map((row) => row.dataset.rarity)).toEqual(['rare', 'common']);
    const [rareRow, commonRow] = rows;
    expect(rareRow).toHaveTextContent('碎片 +25');
    expect(commonRow).toHaveTextContent('+7');
    expect(commonRow).toHaveTextContent('新 8');
    expect(commonRow).toHaveTextContent('碎片 +20');
  });

  it('收下 is the main key and 去装扮 the second', async () => {
    const { onTake, onDress } = show();
    const take = screen.getByRole('button', { name: '收下' });
    expect(take).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: '去装扮' }));
    expect(onDress).toHaveBeenCalledTimes(1);
    await userEvent.click(take);
    expect(onTake).toHaveBeenCalledTimes(1);
  });
});
