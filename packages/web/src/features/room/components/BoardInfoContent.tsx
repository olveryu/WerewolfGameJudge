/** Public role composition inside the shared game configuration card. */
import './BoardInfoContent.css';

import type { ReactNode } from 'react';

import { FactionChip } from '@/components/FactionChip';
import { Pressable } from '@/components/Pressable';
import { RolePortrait, type RolePortraitImage } from '@/components/RolePortrait';
import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';
import { TESTIDS } from '@/testids';

/** Renders configured role counts and reports previews without revealing dealt identities. */
export function BoardInfoContent<Id extends string>({
  sections,
  brush = false,
  compact = false,
  getPortrait,
  onRolePress,
  footer,
}: {
  readonly sections: readonly BoardInfoSection<Id>[];
  readonly brush?: boolean;
  readonly compact?: boolean;
  readonly getPortrait?: (roleId: string) => RolePortraitImage;
  /** Every role row opens a preview: a role the player cannot inspect is a bug. */
  readonly onRolePress: (roleId: Id) => void;
  /** Game-specific actions under the roles (e.g. werewolf board nominations). */
  readonly footer: ReactNode;
}) {
  return (
    <div
      className="board-info-content"
      data-brush={brush}
      data-compact={compact}
      data-illustrated={!!getPortrait}
    >
      {sections.map(
        (section) =>
          section.items.length > 0 && (
            <div key={section.title} className="board-info-category" data-faction={section.tone}>
              <span className="board-info-category-label">
                {section.title}
                {!compact && !getPortrait && !brush && '：'}
              </span>
              <div className="board-info-chips">
                {section.items.map((item) => {
                  const label =
                    item.count > 1 ? `${item.displayName}×${item.count}` : item.displayName;
                  return getPortrait ? (
                    <Pressable
                      key={item.roleId}
                      onClick={() => onRolePress(item.roleId)}
                      data-testid={TESTIDS.boardInfoRoleChip(item.roleId)}
                    >
                      <span className="board-info-portrait">
                        <RolePortrait image={getPortrait(item.roleId)} size="lg" />
                        {label}
                      </span>
                    </Pressable>
                  ) : (
                    <FactionChip
                      key={item.roleId}
                      label={label}
                      tone={section.tone}
                      size="md"
                      onPress={() => onRolePress(item.roleId)}
                      fill={brush ? 'brush' : compact ? 'slip' : 'paper'}
                      showChevron={brush}
                      data-testid={TESTIDS.boardInfoRoleChip(item.roleId)}
                    />
                  );
                })}
              </div>
            </div>
          ),
      )}
      {footer !== null && footer !== false && <div className="board-info-footer">{footer}</div>}
    </div>
  );
}
