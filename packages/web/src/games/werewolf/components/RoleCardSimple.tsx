/**
 * RoleCardSimple (werewolf) — a werewolf role's introduction: the shared identity card's `intro`
 * entry (`IdentityRevealDialog`), the same dwell frame as the own reveal.
 *
 * It only computes what the card shows: the presented identity (after displayAs, or the real one in
 * the judge's view), its faction row, the variant switch in the left column when a board slot has
 * one, and the keys — 关闭, AI 攻略 while an AI chat is mounted, and on the config screen the board
 * key. The card colours nothing by faction, so a disguised role never leaks its real faction.
 */
import { getRoleCard, type RoleId } from '@game-judge/game-engine/games/werewolf/public';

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

interface RoleCardSimpleProps {
  readonly visible: boolean;
  readonly roleId: RoleId | null;
  readonly onClose: () => void;
  /** Shows the role's real identity (skipping the displayAs disguise): the judge-view preview. */
  readonly showRealIdentity?: boolean;
  /** Dual-seer label (1 or 2): the role name reads "X号预言家". */
  readonly seerLabel?: number;
  /** Every variant roleId including the base role; the left column switches between them. */
  readonly variantIds?: readonly RoleId[];
  /** Currently selected variant roleId. */
  readonly activeVariant?: RoleId;
  /** Called when the user picks a variant. */
  readonly onVariantSelect?: (variantId: RoleId) => void;
  /** The config screen's board action; absent everywhere else (room, board picker, encyclopedia). */
  readonly isBoardSelected?: boolean;
  /** Called when the user taps 加入板子 / 移出板子. */
  readonly onBoardAction?: () => void;
  /** Overrides the mounted-chat handler; receives the card's presented identity. */
  readonly onAskAI?: (displayRoleId: RoleId) => void;
}

function variantDetail(
  variantIds: readonly RoleId[],
  activeVariant: RoleId,
  onVariantSelect: (variantId: RoleId) => void,
): RevealDetail {
  return {
    kind: 'variant',
    label: '变体',
    options: variantIds.map((id) => ({
      id,
      label: getRoleCard(id).displayName,
      testId: TESTIDS.configVariantOption(id),
    })),
    selectedId: activeVariant,
    onSelect: (id) => {
      const picked = variantIds.find((variantId) => variantId === id);
      if (picked === undefined) {
        throw new Error(`[FAIL-FAST] Variant ${id} is not one of ${variantIds.join(', ')}`);
      }
      onVariantSelect(picked);
    },
  };
}

function introActions(
  askAI: (() => void) | null,
  isBoardSelected: boolean | undefined,
  onBoardAction: (() => void) | undefined,
): IntroActions {
  if (onBoardAction !== undefined) {
    return {
      kind: 'board',
      onAskAI: askAI,
      selected: isBoardSelected === true,
      onToggle: onBoardAction,
    };
  }
  return askAI === null ? NO_INTRO_ACTIONS : { kind: 'ai', onAskAI: askAI };
}

export function RoleCardSimple({
  visible,
  roleId,
  onClose,
  showRealIdentity,
  seerLabel,
  variantIds,
  activeVariant,
  onVariantSelect,
  isBoardSelected,
  onBoardAction,
  onAskAI,
}: RoleCardSimpleProps) {
  const isAssistantAvailable = useAssistantAvailable('werewolf');
  // The card leaves showing the identity it showed after the caller has cleared it.
  const shown = useOverlayContent(visible && roleId !== null ? (activeVariant ?? roleId) : null);
  if (shown.content === null) return null;
  const intro = toWerewolfRoleIntro(shown.content, { showRealIdentity, seerLabel });
  const handleAskAI =
    onAskAI ??
    (isAssistantAvailable ? (id: RoleId) => askWerewolfAssistantAboutRole(id, onClose) : null);
  const askAI = handleAskAI === null ? null : () => handleAskAI(intro.displayId);
  const hasVariants =
    variantIds !== undefined &&
    variantIds.length > 1 &&
    activeVariant !== undefined &&
    onVariantSelect !== undefined;
  const face =
    hasVariants && intro.face.kind === 'role'
      ? {
          ...intro.face,
          details: [
            ...intro.face.details,
            variantDetail(variantIds, activeVariant, onVariantSelect),
          ],
        }
      : intro.face;

  return (
    <RoleIntroDialog
      open={shown.open}
      onExitComplete={shown.onExitComplete}
      intro={{ role: intro.role, background: intro.background, face }}
      gameType="werewolf"
      actions={introActions(askAI, isBoardSelected, onBoardAction)}
      onClose={onClose}
      testIds={ROLE_INTRO_TEST_IDS}
    />
  );
}
