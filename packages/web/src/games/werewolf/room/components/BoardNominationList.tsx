/**
 * BoardNominationModal — the room's board suggestions.
 *
 * Each card shows the board name, the submitter, the faction counts and, expanded, the per-faction
 * role chips, with upvote, withdraw (own suggestion) and adopt (host) actions.
 * The cards fold as an exclusive accordion (the shared Disclosure, header variant, one group): the
 * first card opens with the list, opening another closes it. Pressing a role chip opens its skill
 * card. Mounted means open.
 */
import './BoardNominationList.css';

import {
  type BoardNomination,
  findMatchingPresetName,
  getPlayerCount,
  type RoleId,
} from '@game-judge/game-engine/games/werewolf/public';
import { useId, useState } from 'react';

import forest from '@/assets/game-art/werewolf.webp';
import { Button } from '@/components/Button';
import { Disclosure } from '@/components/Disclosure';
import { InkIcon } from '@/components/InkIcon';
import { InkWash } from '@/components/InkWash';
import type { SubmitKey } from '@/components/keyPress';
import { PanelDialog } from '@/components/PanelDialog';
import { RolePortrait } from '@/components/RolePortrait';
import { BoardInfoContent } from '@/features/room/components/BoardInfoContent';
import { createWerewolfBoardInfoSections } from '@/games/werewolf/boardRoles';
import { RoleCardSimple } from '@/games/werewolf/components/RoleCardSimple';
import {
  computeFactionStats,
  getKeyRoles,
} from '@/games/werewolf/screens/ConfigScreen/configHelpers';
import { TESTIDS } from '@/testids';

import { getRolePortrait } from '../../assets/roleAvatars';

function NominationCard({
  nomination,
  myUserId,
  isHost,
  isReadOnly,
  group,
  defaultOpen,
  onRolePress,
  upvoteKey,
  withdrawKey,
  adoptKey,
}: {
  readonly nomination: BoardNomination;
  readonly myUserId: string;
  readonly isHost: boolean;
  readonly isReadOnly: boolean;
  /** Exclusive group of the list's cards (unique on the page). */
  readonly group: string;
  readonly defaultOpen: boolean;
  readonly onRolePress: (roleId: RoleId) => void;
  readonly upvoteKey: SubmitKey;
  readonly withdrawKey: SubmitKey;
  readonly adoptKey: SubmitKey;
}) {
  const isMine = nomination.userId === myUserId;
  const hasUpvoted = nomination.upvoters.includes(myUserId);
  const roles = nomination.roles;
  const boardName = findMatchingPresetName(roles) ?? '自定义配置';
  const stats = computeFactionStats(roles);

  return (
    <article className="nomination-card">
      <Disclosure
        variant="header"
        defaultOpen={defaultOpen}
        name={group}
        testId={TESTIDS.boardNominationCardHeader(nomination.userId)}
        header={() => (
          <span className="nomination-card-header">
            <InkWash src={forest} className="nomination-scene" />
            {getKeyRoles(roles, 1).map(({ roleId }) => (
              <RolePortrait key={roleId} image={getRolePortrait(roleId)} size="lg" />
            ))}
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
            </span>
          </span>
        )}
      >
        <div className="nomination-roles">
          <BoardInfoContent
            brush
            sections={createWerewolfBoardInfoSections(roles)}
            onRolePress={onRolePress}
            footer={null}
          />
        </div>
      </Disclosure>

      <div className="nomination-actions">
        <Button
          variant="secondary"
          size="md"
          pressed={hasUpvoted}
          submit={upvoteKey}
          disabled={isReadOnly}
        >
          <InkIcon name={hasUpvoted ? 'liked' : 'like'} />
          {nomination.upvoters.length > 0 ? `${nomination.upvoters.length}` : '点赞'}
        </Button>
        {isMine && (
          <Button variant="danger-outline" size="md" submit={withdrawKey} disabled={isReadOnly}>
            <InkIcon name="close" />
            撤回
          </Button>
        )}
        {isHost && (
          <Button variant="secondary" size="md" submit={adoptKey} disabled={isReadOnly}>
            <InkIcon name="check" />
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
  upvoteKey,
  withdrawKey,
  adoptKey,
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
  readonly upvoteKey: (targetUserId: string) => SubmitKey;
  readonly withdrawKey: SubmitKey;
  /** Host adopts a nominated board (clearing seats first when the count changes), then `onAdopted`. */
  readonly adoptKey: (nomination: BoardNomination, onAdopted: () => void) => SubmitKey;
  readonly onClose: () => void;
}) {
  const entries = Object.values(nominations).sort((a, b) => b.upvoters.length - a.upvoters.length);
  // Exclusive accordion: one card open at a time, the first entry when the list opens.
  const cardGroup = useId();
  const [previewRoleId, setPreviewRoleId] = useState<RoleId | null>(null);

  return (
    <>
      <PanelDialog
        height="full"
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
          <p className="nomination-empty">
            <InkIcon name="pen" className="ink-empty-mark" />
            还没有人提建议
          </p>
        ) : (
          entries.map((nomination, index) => (
            <NominationCard
              key={nomination.userId}
              nomination={nomination}
              myUserId={myUserId}
              isHost={isHost}
              isReadOnly={isReadOnly}
              group={cardGroup}
              defaultOpen={index === 0}
              onRolePress={setPreviewRoleId}
              upvoteKey={upvoteKey(nomination.userId)}
              withdrawKey={withdrawKey}
              adoptKey={adoptKey(nomination, onClose)}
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
