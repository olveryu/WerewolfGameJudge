/**
 * WerewolfRoleDetailExtra — the werewolf encyclopedia role introduction's AI 攻略 pill, injected
 * through the shared encyclopedia's `roleDetailExtra` slot. Shown only while an AI chat is mounted.
 */
import '@/games/werewolf/components/RoleCardSimple.css';

import { isValidRoleId } from '@game-judge/game-engine/games/werewolf/public';

import { Chip } from '@/components/Chip';
import type { EncyclopediaRoleEntry } from '@/features/encyclopedia/encyclopediaSource';
import { askAIAboutRole, useAIChatAvailable } from '@/games/werewolf/services/aiChatBridge';
import IconSparklesOutline from '~icons/ion/sparkles-outline';

export function WerewolfRoleDetailExtra({
  entry,
  onClose,
}: {
  readonly entry: EncyclopediaRoleEntry;
  readonly onClose: () => void;
}) {
  const isAIChatAvailable = useAIChatAvailable();
  const roleId = entry.id;
  if (!isValidRoleId(roleId)) {
    throw new Error(`[FAIL-FAST] Werewolf encyclopedia entry is not a role: ${roleId}`);
  }
  if (!isAIChatAvailable) return null;

  return (
    <span className="role-ai-anchor">
      <Chip tone={entry.factionColorKey} onClick={() => askAIAboutRole(roleId, onClose)}>
        <IconSparklesOutline aria-hidden />
        AI 攻略
      </Chip>
    </span>
  );
}
