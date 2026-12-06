/**
 * RoleCardSimple (werewolf) — a werewolf role's introduction: the shared identity card's `intro`
 * entry (`IdentityRevealDialog`), the same dwell frame as the own reveal.
 *
 * It only computes what the card shows: the presented identity (after displayAs, or the real one in
 * the judge's view), its faction row, the variant switch in the left column when a board slot has
 * one, and the keys — 关闭, AI 攻略 while an AI chat is mounted, and on the config screen the board
 * key. Every prop is required: a screen without a variant switch or a board key says so with
 * null. The card colours nothing by faction, so a disguised role never leaks its real faction.
 */
import { getRoleCard, type RoleId } from '@game-judge/game-engine/games/werewolf/public';

import type { KeyPress } from '@/components/keyPress';
import { useOverlayContent } from '@/components/useOverlayContent';
import {
  type IntroActions,
  NO_INTRO_ACTIONS,
  type RevealDetail,
  ROLE_INTRO_TEST_IDS,
  RoleIntroDialog,
} from '@/features/room/components/identityReveal/IdentityRevealDialog';
import { askWerewolfAssistantAboutRole } from '@/games/werewolf/assistant/werewolfAssistant';
import { useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';

import { toWerewolfRoleIntro } from './WerewolfRoleCardAdapter';

/** The left column's variant switch: a board slot's base role and its variant (exactly two). */
export interface RoleCardVariant {
  readonly ids: readonly RoleId[];
  readonly active: RoleId;
  readonly onSelect: (variantId: RoleId) => void;
}

/** The config screen's board key: whether the role is on the board, and 加入板子 / 移出板子. */
export interface RoleCardBoardAction {
  readonly selected: boolean;
  readonly toggleKey: KeyPress;
}

interface RoleCardSimpleProps {
  readonly visible: boolean;
  readonly roleId: RoleId | null;
  readonly onClose: () => void;
  /** Shows the role's real identity (skipping the displayAs disguise): the judge-view preview. */
  readonly showRealIdentity: boolean;
  /** The variant switch; null where the role has no variant or the screen cannot change it. */
  readonly variant: RoleCardVariant | null;
  /** The board key; null everywhere but the config screen. */
  readonly board: RoleCardBoardAction | null;
}

function variantDetail(variant: RoleCardVariant): RevealDetail {
  return {
    kind: 'variant',
    label: '变体',
    options: variant.ids.map((id) => ({
      id,
      label: getRoleCard(id).displayName,
      testId: TESTIDS.configVariantOption(id),
    })),
    selectedId: variant.active,
    onSelect: (id) => {
      const picked = variant.ids.find((variantId) => variantId === id);
      if (picked === undefined) {
        throw new Error(`[FAIL-FAST] Variant ${id} is not one of ${variant.ids.join(', ')}`);
      }
      variant.onSelect(picked);
    },
  };
}

function introActions(askAI: (() => void) | null, board: RoleCardBoardAction | null): IntroActions {
  if (board !== null) {
    return { kind: 'board', onAskAI: askAI, selected: board.selected, toggleKey: board.toggleKey };
  }
  return askAI === null ? NO_INTRO_ACTIONS : { kind: 'ai', onAskAI: askAI };
}

export function RoleCardSimple({
  visible,
  roleId,
  onClose,
  showRealIdentity,
  variant,
  board,
}: RoleCardSimpleProps) {
  const isAssistantAvailable = useAssistantAvailable('werewolf');
  // The card leaves showing the identity it showed after the caller has cleared it.
  const shown = useOverlayContent(visible && roleId !== null ? (variant?.active ?? roleId) : null);
  if (shown.content === null) return null;
  const intro = toWerewolfRoleIntro(shown.content, showRealIdentity);
  // AI 攻略 asks about the presented identity, while a room chat is mounted.
  const askAI = isAssistantAvailable
    ? () => askWerewolfAssistantAboutRole(intro.displayId, onClose)
    : null;
  const face =
    variant === null
      ? intro.face
      : { ...intro.face, details: [...intro.face.details, variantDetail(variant)] };

  return (
    <RoleIntroDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      intro={{ role: intro.role, background: intro.background, face }}
      gameType="werewolf"
      actions={introActions(askAI, board)}
      onClose={onClose}
      testIds={ROLE_INTRO_TEST_IDS}
    />
  );
}
