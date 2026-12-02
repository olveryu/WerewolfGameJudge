/** The one role-portrait image: role cards, the encyclopedia, the home spotlight and night steps. */
import './RolePortrait.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { assetLog } from '@/utils/logger';

/** A role's hand-drawn art, with the game and role it belongs to for the failure log. */
export interface RolePortraitImage {
  readonly gameType: GameType;
  readonly roleId: string;
  readonly url: string;
}

/** Logs a role portrait that failed to load: the one failure record for every portrait image. */
export function logRolePortraitFailure(image: RolePortraitImage): void {
  assetLog.warn('角色立绘加载失败', {
    gameType: image.gameType,
    roleId: image.roleId,
    url: image.url,
  });
}

/** Source art is 512×512 (assets/avatars/web); the attributes reserve the box (no CLS). */
const PORTRAIT_INTRINSIC_PX = 512;

/**
 * A decorative portrait (`alt=""`): the role's name is always written beside it. A failed load
 * is logged and leaves the reserved box empty; the text around it carries the information.
 */
export function RolePortrait({
  image,
  size,
  loading,
  testId,
}: {
  readonly image: RolePortraitImage;
  readonly size: 'md' | 'lg' | 'card';
  /** `lazy` only for images that usually start below the fold; eager is the browser default. */
  readonly loading: 'eager' | 'lazy';
  readonly testId?: string;
}) {
  return (
    <img
      className="role-portrait"
      data-size={size}
      src={image.url}
      alt=""
      width={PORTRAIT_INTRINSIC_PX}
      height={PORTRAIT_INTRINSIC_PX}
      decoding="async"
      loading={loading}
      data-testid={testId}
      onError={() => logRolePortraitFailure(image)}
    />
  );
}
