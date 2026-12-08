/**
 * Word-category choice backed by the live inventory: categories are D1 data, so the
 * schema supplies only the "all" choice and the inventory supplies every category,
 * its name and whether it is selectable today. Loading and empty inventories render as hints; errors go through the
 * shared error pipeline. Submission is gated by useUndercoverConfigSubmitGate.
 */

import type { UndercoverConfig } from '@game-judge/game-engine/games/undercover/public';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import {
  GameSettingsChoice,
  GameSettingsHint,
  GameSettingsIssue,
  GameSettingsLabel,
  GameSettingsSection,
} from '@/components/GameSettings';
import type {
  ConfigFieldRendererProps,
  ConfigSubmitGate,
} from '@/features/room/config/GameConfigScreenDefinition';
import { TESTIDS } from '@/testids';
import { handleError } from '@/utils/errorPipeline';
import { configLog } from '@/utils/logger';

import {
  type UndercoverInventory,
  undercoverInventoryOptions,
} from '../services/undercoverInventory';

function isAvailable(value: unknown, allValue: string, inventory: UndercoverInventory): boolean {
  return (
    value === allValue ||
    inventory.categories.some((category) => category.available && category.id === value)
  );
}

/** Category field of the undercover config form, limited to categories that have words today. */
export function UndercoverCategoryField({
  spec,
  value,
  onChange,
  issueMessage,
  testId,
}: ConfigFieldRendererProps) {
  if (spec.kind !== 'catalogChoice' || typeof spec.allValue !== 'string') {
    throw new Error(
      '[FAIL-FAST] Undercover category renderer requires a string catalogChoice field',
    );
  }
  const allValue = spec.allValue;
  const inventory = useQuery(undercoverInventoryOptions);
  useEffect(() => {
    if (inventory.error !== null) {
      handleError(inventory.error, {
        label: '读取词语分类',
        logger: configLog,
        alertMessage: '读取词语分类失败，请重试',
      });
    }
  }, [inventory.error]);

  const options = [
    { value: allValue, label: spec.allLabel },
    ...(inventory.isSuccess ? inventory.data.categories : []).flatMap((category) =>
      category.available ? [{ value: category.id, label: category.name }] : [],
    ),
  ];
  const selected = typeof value === 'string' ? value : null;

  return (
    <div data-testid={testId}>
      {inventory.isPending ? (
        <GameSettingsSection>
          <GameSettingsLabel>{spec.label}</GameSettingsLabel>
          <GameSettingsHint>正在读取分类</GameSettingsHint>
        </GameSettingsSection>
      ) : inventory.isSuccess && !inventory.data.hasAnyWords ? (
        <GameSettingsSection>
          <GameSettingsLabel>{spec.label}</GameSettingsLabel>
          <GameSettingsHint>暂无可用词语</GameSettingsHint>
        </GameSettingsSection>
      ) : (
        <GameSettingsChoice<string | null>
          title={spec.label}
          hint={spec.hint}
          options={options}
          value={selected}
          onChange={onChange}
          optionTestId={(option) =>
            TESTIDS.gameConfigFieldOption('undercover', 'category', String(option))
          }
        />
      )}
      {issueMessage !== null && (
        <GameSettingsIssue testId={TESTIDS.gameConfigFieldIssue('undercover', 'category')}>
          {issueMessage}
        </GameSettingsIssue>
      )}
    </div>
  );
}

/** Create/save is blocked until the inventory has loaded and the chosen category has words. */
export function useUndercoverConfigSubmitGate(config: UndercoverConfig): ConfigSubmitGate {
  const inventory = useQuery(undercoverInventoryOptions);
  if (!inventory.isSuccess) {
    return {
      isReady: false,
      blockedTitle: '分类尚未就绪',
      blockedMessage: '请等待分类加载完成，或重试读取分类',
    };
  }
  if (!inventory.data.hasAnyWords || !isAvailable(config.category, 'all', inventory.data)) {
    return {
      isReady: false,
      blockedTitle: '暂无可用词语',
      blockedMessage: '请选择有可用词语的分类，或稍后重试',
    };
  }
  return { isReady: true, blockedTitle: '', blockedMessage: '' };
}
