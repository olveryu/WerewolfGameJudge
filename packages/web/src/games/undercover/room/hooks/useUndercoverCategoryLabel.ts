/**
 * Display name of the room's configured word category. Categories are D1 data, so the name comes
 * from the live inventory (the same query the config form reads). A configured category missing
 * from the inventory was deleted by an admin after the room was set up; the room names it as
 * deleted and the next deal fails as an empty inventory.
 */
import {
  UNDERCOVER_ALL_CATEGORIES_LABEL,
  type UndercoverConfig,
} from '@game-judge/game-engine/games/undercover/public';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { handleError } from '@/utils/errorPipeline';
import { roomScreenLog } from '@/utils/logger';

import { undercoverInventoryOptions } from '../../services/undercoverInventory';

const UNDERCOVER_DELETED_CATEGORY_LABEL = '已删除的分类';
const UNDERCOVER_CATEGORY_LOADING_LABEL = '正在读取分类';
const UNDERCOVER_CATEGORY_FAILED_LABEL = '分类读取失败';

export function useUndercoverCategoryLabel(category: UndercoverConfig['category']): string {
  const inventory = useQuery({ ...undercoverInventoryOptions, enabled: category !== 'all' });
  useEffect(() => {
    if (inventory.error !== null) {
      handleError(inventory.error, {
        label: '读取词语分类',
        logger: roomScreenLog,
        alertMessage: '读取词语分类失败，请重试',
      });
    }
  }, [inventory.error]);
  const entry = inventory.isSuccess
    ? inventory.data.categories.find(({ id }) => id === category)
    : undefined;
  const isDeleted = category !== 'all' && inventory.isSuccess && entry === undefined;
  useEffect(() => {
    if (isDeleted) {
      roomScreenLog.warn('Configured undercover category is not in the inventory', { category });
    }
  }, [isDeleted, category]);
  if (category === 'all') return UNDERCOVER_ALL_CATEGORIES_LABEL;
  if (inventory.isPending) return UNDERCOVER_CATEGORY_LOADING_LABEL;
  if (inventory.isError) return UNDERCOVER_CATEGORY_FAILED_LABEL;
  return entry === undefined ? UNDERCOVER_DELETED_CATEGORY_LABEL : entry.name;
}
