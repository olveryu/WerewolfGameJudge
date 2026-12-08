import { wordCategoryIdSchema } from '@game-judge/game-engine/product/wordSupply';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { UndercoverInventory } from '../../../services/undercoverInventory';
import { useUndercoverCategoryLabel } from '../useUndercoverCategoryLabel';

const KEPT = wordCategoryIdSchema.parse('testCategory');
const DELETED = wordCategoryIdSchema.parse('otherTestCategory');

const inventory: UndercoverInventory = {
  categories: [{ id: KEPT, name: '测试分类', available: false }],
  hasAnyWords: true,
};

vi.mock('../../../services/undercoverInventory', () => ({
  undercoverInventoryOptions: {
    queryKey: ['undercover-label-test'],
    queryFn: async () => inventory,
  },
}));

function Label({ category }: { readonly category: typeof KEPT | 'all' }) {
  return <span>{useUndercoverCategoryLabel(category)}</span>;
}

function renderLabel(category: typeof KEPT | 'all') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Label category={category} />
    </QueryClientProvider>,
  );
}

describe('useUndercoverCategoryLabel', () => {
  it('names a configured category from the inventory, even below the pair threshold', async () => {
    renderLabel(KEPT);
    expect(await screen.findByText('测试分类')).toBeDefined();
  });

  it('names a category deleted after the room was configured', async () => {
    renderLabel(DELETED);
    expect(await screen.findByText('已删除的分类')).toBeDefined();
  });

  it('names the all choice without reading the inventory', () => {
    renderLabel('all');
    expect(screen.getByText('全部分类')).toBeDefined();
  });
});
