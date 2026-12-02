/**
 * RoleCardSimple (werewolf) — the werewolf role introduction over the shared `RoleIntroSheet`.
 *
 * Role data comes from `toRevealRoleData`; the AI pill and the variant pill bar go into the shared
 * card's footer. Every faction color follows the presented identity (after displayAs), the same
 * identity the card shows, so a disguised role never leaks its real faction.
 */
import './RoleCardSimple.css';
import './faction.css';

import { getRoleCard, type RoleId } from '@game-judge/game-engine/games/werewolf/public';

import { Button } from '@/components/Button';
import { Chip } from '@/components/Chip';
import { useOverlayContent } from '@/components/useOverlayContent';
import { RoleIntroSheet } from '@/features/room/components/RoleIntroSheet';
import { askWerewolfAssistantAboutRole } from '@/games/werewolf/assistant/werewolfAssistant';
import { useAssistantAvailable } from '@/services/assistant/assistantBridge';
import { TESTIDS } from '@/testids';
import IconSparklesOutline from '~icons/ion/sparkles-outline';

import { toRevealRoleData } from './WerewolfRoleCardAdapter';

interface RoleCardSimpleProps {
  readonly visible: boolean;
  readonly roleId: RoleId | null;
  readonly onClose: () => void;
  /** Shows the role's real identity (skipping the displayAs disguise): the judge-view preview. */
  readonly showRealIdentity?: boolean;
  /** Dual-seer label (1 or 2): the role name reads "X号预言家". */
  readonly seerLabel?: number;
  /** Every variant roleId including the base role; the pill bar shows when there are several. */
  readonly variantIds?: readonly RoleId[];
  /** Currently selected variant roleId. */
  readonly activeVariant?: RoleId;
  /** Called when the user taps a variant pill. */
  readonly onVariantSelect?: (variantId: RoleId) => void;
  /** The config screen's board action; absent everywhere else (room, board picker, encyclopedia). */
  readonly isBoardSelected?: boolean;
  /** Called when the user taps 加入板子 / 移出板子. */
  readonly onBoardAction?: () => void;
  /** Overrides the mounted-chat handler; receives the card's presented identity. */
  readonly onAskAI?: (displayRoleId: RoleId) => void;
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
  const role = toRevealRoleData(shown.content, { showRealIdentity, seerLabel });
  const handleAskAI =
    onAskAI ??
    (isAssistantAvailable ? (id: RoleId) => askWerewolfAssistantAboutRole(id, onClose) : undefined);
  const showVariantBar =
    variantIds !== undefined && variantIds.length > 1 && onVariantSelect !== undefined;

  return (
    <RoleIntroSheet
      open={shown.open}
      role={role}
      onClose={onClose}
      onExitComplete={shown.onExitComplete}
      footer={
        <>
          {handleAskAI !== undefined && (
            <span className="role-ai-anchor">
              <Chip tone={role.alignment} onClick={() => handleAskAI(role.displayId)}>
                <IconSparklesOutline aria-hidden />
                AI 攻略
              </Chip>
            </span>
          )}
          {showVariantBar && (
            <div className="role-variant-bar">
              {variantIds.map((id) => (
                <Chip
                  key={id}
                  tone={role.alignment}
                  pressed={id === activeVariant}
                  data-testid={TESTIDS.configVariantOption(id)}
                  onClick={() => onVariantSelect(id)}
                >
                  {getRoleCard(id).displayName}
                </Chip>
              ))}
            </div>
          )}
          {onBoardAction !== undefined && (
            <Button
              tone={role.alignment}
              fullWidth
              onClick={onBoardAction}
              data-testid={TESTIDS.configRoleBoardAction}
            >
              {isBoardSelected === true ? '移出板子' : '加入板子'}
            </Button>
          )}
        </>
      }
    />
  );
}
