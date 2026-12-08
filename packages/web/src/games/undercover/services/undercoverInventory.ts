/**
 * Public category metadata only; word pairs remain owned by the room allocation endpoint.
 * Categories are D1 data: the response lists every category in admin order with its name, and
 * `available` marks those holding enough active pairs for a room to pick.
 */
import {
  wordCategoryIdSchema,
  wordCategoryNameSchema,
} from '@game-judge/game-engine/product/wordSupply';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';

import { apiClient } from '@/platform/http/client';

const inventorySchema = z.strictObject({
  categories: z.array(
    z.strictObject({
      id: wordCategoryIdSchema,
      name: wordCategoryNameSchema,
      available: z.boolean(),
    }),
  ),
  hasAnyWords: z.boolean(),
});

export type UndercoverInventory = z.infer<typeof inventorySchema>;

export const undercoverInventoryOptions = queryOptions({
  queryKey: ['games', 'undercover', 'inventory', 'categories'] as const,
  queryFn: () =>
    apiClient.json({
      method: 'GET',
      path: '/api/games/undercover/inventory/categories',
      auth: 'required',
      idempotent: true,
      decode: (value) => inventorySchema.parse(value),
    }),
  staleTime: 0,
});
