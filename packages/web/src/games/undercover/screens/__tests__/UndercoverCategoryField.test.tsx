import {
  DEFAULT_UNDERCOVER_CONFIG,
  UNDERCOVER_CONFIG_SCHEMA,
  type UndercoverConfig,
} from '@game-judge/game-engine/games/undercover/public';
import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { UndercoverInventory } from '../../services/undercoverInventory';
import { UndercoverCategoryField, useUndercoverConfigSubmitGate } from '../UndercoverCategoryField';

const READY = wordCategoryIdSchema.parse('testCategory');
const SHORT = wordCategoryIdSchema.parse('otherTestCategory');

const inventory = vi.hoisted(() => ({ current: null as UndercoverInventory | null }));

vi.mock('../../services/undercoverInventory', () => ({
  undercoverInventoryOptions: {
    queryKey: ['undercover-test'],
    queryFn: async () => inventory.current,
  },
}));

function Settings({ config }: { readonly config: UndercoverConfig }) {
  const gate = useUndercoverConfigSubmitGate(config);
  return (
    <>
      <UndercoverCategoryField
        spec={UNDERCOVER_CONFIG_SCHEMA.fields.category}
        value={config.category}
        onChange={() => {}}
        issueMessage={null}
        testId="category"
      />
      <span>{gate.isReady ? '允许保存' : '不能保存'}</span>
    </>
  );
}

function renderSettings(config: UndercoverConfig) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Settings config={config} />
    </QueryClientProvider>,
  );
}

describe('Undercover category availability', () => {
  it('allows all when inventory exists but no category reaches the threshold', async () => {
    inventory.current = {
      categories: [{ id: SHORT, name: '不足分类', available: false }],
      hasAnyWords: true,
    };
    renderSettings(DEFAULT_UNDERCOVER_CONFIG);
    expect(await screen.findByText('允许保存')).toBeDefined();
    expect(screen.getByRole('radio', { name: '全部分类' })).toBeDefined();
    expect(screen.queryByRole('radio', { name: '不足分类' })).toBeNull();
  });

  it('offers every available D1 category by its name, in inventory order', async () => {
    inventory.current = {
      categories: [
        { id: READY, name: '后台新建分类', available: true },
        { id: SHORT, name: '不足分类', available: false },
      ],
      hasAnyWords: true,
    };
    renderSettings({ ...DEFAULT_UNDERCOVER_CONFIG, category: READY });
    expect(await screen.findByText('允许保存')).toBeDefined();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
    expect(screen.getByRole('radio', { name: '后台新建分类' })).toBeDefined();
    expect(screen.queryByRole('radio', { name: '不足分类' })).toBeNull();
  });

  it('blocks saving a category that is unavailable or no longer exists', async () => {
    inventory.current = {
      categories: [{ id: SHORT, name: '不足分类', available: false }],
      hasAnyWords: true,
    };
    renderSettings({ ...DEFAULT_UNDERCOVER_CONFIG, category: READY });
    expect(await screen.findByRole('radio', { name: '全部分类' })).toBeDefined();
    expect(screen.getByText('不能保存')).toBeDefined();
  });
});
