/**
 * BoardNominationModal — the room's board suggestions.
 *
 * Each card shows the board name, the submitter, the faction counts and, expanded, the per-faction
 * role chips (FactionRoleList), with upvote, withdraw (own suggestion) and adopt (host) actions.
 * Pressing a role chip opens its skill card. Mounted means open.
 */
import './BoardNominationList.css';

import {
  type BoardNomination,
  findMatchingPresetName,
  getPlayerCount,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { useState } from 'react';

import { Button } from '@/components/Button';
import { PanelDialog } from '@/components/PanelDialog';
import { Pressable } from '@/components/Pressable';
import { FactionRoleList } from '@/games/werewolf/components/FactionRoleList';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import { computeFactionStats } from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import IconCheckmarkCircleOutline from '~icons/ion/checkmark-circle-outline';
import IconChevronDown from '~icons/ion/chevron-down';
import IconChevronUp from '~icons/ion/chevron-up';
import IconCloseCircleOutline from '~icons/ion/close-circle-outline';
import IconThumbsUp from '~icons/ion/thumbs-up';
import IconThumbsUpOutline from '~icons/ion/thumbs-up-outline';

function NominationCard({
  nomination,
  myUserId,
  isHost,
  isReadOnly,
  expanded,
  onToggle,
  onRolePress,
  onUpvote,
  onWithdraw,
  onAdopt,
}: {
  readonly nomination: BoardNomination;
  readonly myUserId: string;
  readonly isHost: boolean;
  readonly isReadOnly: boolean;
  readonly expanded: boolean;
  readonly onToggle: () => void;
  readonly onRolePress: (roleId: RoleId) => void;
  readonly onUpvote: (targetUserId: string) => void;
  readonly onWithdraw: () => void;
  readonly onAdopt: (roles: readonly RoleId[]) => void;
}) {
  const isMine = nomination.userId === myUserId;
  const hasUpvoted = nomination.upvoters.includes(myUserId);
  const roles = nomination.roles;
  const boardName = findMatchingPresetName(roles) ?? '自定义配置';
  const stats = computeFactionStats(roles);

  return (
    <article className="nomination-card">
      <Pressable pressFeedback="face" fullWidth aria-expanded={expanded} onClick={onToggle}>
        <span className="nomination-card-header">
          <span className="nomination-card-title">
            <span className="nomination-board-name">{boardName}</span>
            <span className="nomination-submitter">
              {nomination.displayName}
              {isMine && '（我）'}
            </span>
          </span>
          <span className="nomination-stats">
            <span className="nomination-player-badge">{getPlayerCount(roles)}人</span>
            <span className="nomination-stat-summary">
              狼{stats.wolfCount} 神{stats.godCount} 民{stats.villagerCount}
              {stats.thirdCount > 0 ? ` 特${stats.thirdCount}` : ''}
            </span>
            {expanded ? <IconChevronUp aria-hidden /> : <IconChevronDown aria-hidden />}
          </span>
        </span>
      </Pressable>

      {expanded && (
        <div className="nomination-roles">
          <FactionRoleList roles={roles} showStats={false} onRolePress={onRolePress} />
          <p className="nomination-role-hint">点击角色名查看能力说明</p>
        </div>
      )}

      <div className="nomination-actions">
        <Button
          variant="secondary"
          size="sm"
          pressed={hasUpvoted}
          disabled={isReadOnly}
          onClick={() => onUpvote(nomination.userId)}
        >
          {hasUpvoted ? <IconThumbsUp aria-hidden /> : <IconThumbsUpOutline aria-hidden />}
          {nomination.upvoters.length > 0 ? `${nomination.upvoters.length}` : '点赞'}
        </Button>
        {isMine && (
          <Button variant="danger-outline" size="sm" disabled={isReadOnly} onClick={onWithdraw}>
            <IconCloseCircleOutline aria-hidden />
            撤回
          </Button>
        )}
        {isHost && (
          <Button
            variant="secondary"
            size="sm"
            disabled={isReadOnly}
            onClick={() => onAdopt(nomination.roles)}
          >
            <IconCheckmarkCircleOutline aria-hidden />
            采纳
          </Button>
        )}
      </div>
    </article>
  );
}

export function BoardNominationModal({
  open,
  onExitComplete,
  nominations,
  myUserId,
  isHost,
  isReadOnly,
  onUpvote,
  onWithdraw,
  onAdopt,
  onClose,
}: {
  readonly open: boolean;
  /** After the exit has played (`useOverlayContent`). */
  readonly onExitComplete?: () => void;
  /** userId → BoardNomination record */
  readonly nominations: Readonly<Record<string, BoardNomination>>;
  readonly myUserId: string;
  readonly isHost: boolean;
  readonly isReadOnly: boolean;
  readonly onUpvote: (targetUserId: string) => void;
  readonly onWithdraw: () => void;
  /** Host adopts a nominated board (the caller clears seats first when the count changes). */
  readonly onAdopt: (roles: readonly RoleId[]) => Promise<void>;
  readonly onClose: () => void;
}) {
  const entries = Object.values(nominations).sort((a, b) => b.upvoters.length - a.upvoters.length);
  // Accordion: one card expanded at a time; the first entry by default.
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const activeUserId = expandedUserId ?? entries[0]?.userId ?? null;
  const toggleCard = (userId: string) =>
    setExpandedUserId((previous) =>
      previous === userId || (previous === null && userId === entries[0]?.userId) ? null : userId,
    );
  const [previewRoleId, setPreviewRoleId] = useState<RoleId | null>(null);

  const handleAdopt = async (roles: readonly RoleId[]) => {
    await onAdopt(roles);
    onClose();
  };

  return (
    <>
      <PanelDialog
        height="expandable"
        unsavedChanges={null}
        open={open}
        onExitComplete={onExitComplete}
        title={`板子建议（${entries.length}）`}
        onClose={onClose}
        footer={null}
      >
        {isReadOnly && (
          <p className="nomination-empty" role="status">
            本局建议已结束
          </p>
        )}
        {entries.length === 0 && !isReadOnly ? (
          <p className="nomination-empty">还没有人提建议</p>
        ) : (
          entries.map((nomination) => (
            <NominationCard
              key={nomination.userId}
              nomination={nomination}
              myUserId={myUserId}
              isHost={isHost}
              isReadOnly={isReadOnly}
              expanded={activeUserId === nomination.userId}
              onToggle={() => toggleCard(nomination.userId)}
              onRolePress={setPreviewRoleId}
              onUpvote={onUpvote}
              onWithdraw={onWithdraw}
              onAdopt={(roles) => void handleAdopt(roles)}
            />
          ))
        )}
      </PanelDialog>

      <RoleCardSimple
        visible={previewRoleId !== null}
        roleId={previewRoleId}
        onClose={() => setPreviewRoleId(null)}
        showRealIdentity
        variant={null}
        board={null}
      />
    </>
  );
}
