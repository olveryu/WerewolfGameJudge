/**
 * The one write of a host's "remember for next room" preference from a config edit.
 *
 * The edit itself belongs to this room and stays applied whatever happens here: a failed write
 * only loses next room's default, so it is reported and never rolls the room's choice back.
 */
import type {
  AnyConfigFieldSpec,
  ConfigFieldValue,
} from '@game-judge/game-engine/platform/config/configSchema';
import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { setRememberedGameConfigField } from '@/features/settings/rememberedGameConfigs';
import { isExpectedStorageError } from '@/features/settings/services/userSettingsStorage';
import { handleError } from '@/utils/errorPipeline';
import { configLog } from '@/utils/logger';

/** Stores `value` as the game's remembered default when the field's spec opts in. */
export function rememberConfigField(
  gameType: GameType,
  key: string,
  spec: AnyConfigFieldSpec,
  value: ConfigFieldValue,
): void {
  if (spec.kind === 'fixed' || spec.isRemembered !== true) return;
  try {
    setRememberedGameConfigField(gameType, key, value);
  } catch (error) {
    handleError(error, {
      label: '保存设置偏好',
      logger: configLog,
      alertMessage: '偏好未保存，请检查浏览器存储权限后重试',
      isExpected: isExpectedStorageError,
    });
  }
}
