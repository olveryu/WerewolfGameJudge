/** The one role-portrait image: role cards, the encyclopedia, night steps and the gacha pack. */
import './RolePortrait.css';

import type { GameType } from '@game-judge/game-engine/platform/protocol/gameTypes';

import { assetLog } from '@/utils/logger';

/** A role's hand-drawn art, with the game and role it belongs to for the failure log. */
export interface RolePortraitImage {
  readonly gameType: GameType;
  readonly roleId: string;
  readonly url: string;
}

/** Every portrait in a game's role → art map: the game's pool for the gacha pack's cover. */
export function rolePortraitPool(
  gameType: GameType,
  imageByRole: Readonly<Record<string, string>>,
): readonly RolePortraitImage[] {
  return Object.entries(imageByRole).map(([roleId, url]) => ({ gameType, roleId, url }));
}

/** Logs a role portrait that failed to load: the one failure record for every portrait image. */
function logRolePortraitFailure(image: RolePortraitImage): void {
  assetLog.warn('角色立绘加载失败', {
    gameType: image.gameType,
    roleId: image.roleId,
    url: image.url,
  });
}

/**
 * Every portrait is square: 512px (assets/avatars/web), or 1024px on the identity reveal's dealt
 * card (assets/reveal/portrait); a game whose art is whole pictures (`cover`) may use smaller
 * squares. The attributes give the browser the square ratio to reserve the box
 * before the bytes arrive (no CLS); CSS sets the rendered size.
 */
const PORTRAIT_INTRINSIC_PX = 512;

/**
 * A decorative portrait (`alt=""`): the role's name is always written beside it. A failed load
 * is logged and leaves the reserved box empty; the text around it carries the information.
 * Portraits load eagerly (the browser default): most start in view, and the reveal card's 1024px
 * portrait is already preloaded with the room's board. A pushed page's portraits below its first
 * screen load lazily, which also keeps the page push from waiting on them (docs/DESIGN.md「Images
 * on a first visit」).
 */
export function RolePortrait({
  image,
  size,
  loading,
  fetchPriority,
  testId,
}: {
  readonly image: RolePortraitImage;
  /**
   * `fill`: the width of the box the caller places it in (the gacha pack's cover).
   * `cover`: the whole box, cropped to it; for art that is a picture, not a cut-out figure.
   * `reveal`: the identity reveal's dealt card, filling its height.
   */
  readonly size: 'md' | 'lg' | 'card' | 'fill' | 'cover' | 'reveal';
  /** `lazy` for a portrait below a pushed page's first screen; eager otherwise. */
  readonly loading?: 'lazy';
  /** Home's one above-the-fold cover image. */
  readonly fetchPriority?: 'high';
  readonly testId?: string;
}) {
  return (
    <img
      crossOrigin="anonymous"
      className="role-portrait"
      data-size={size}
      src={image.url}
      alt=""
      width={PORTRAIT_INTRINSIC_PX}
      height={PORTRAIT_INTRINSIC_PX}
      decoding="async"
      loading={loading}
      fetchPriority={fetchPriority}
      data-testid={testId}
      onError={() => logRolePortraitFailure(image)}
    />
  );
}
