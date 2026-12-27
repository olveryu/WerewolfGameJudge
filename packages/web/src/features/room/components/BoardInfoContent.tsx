/** Public role composition inside the shared game configuration card. */
import './BoardInfoContent.css';

import type { ReactNode } from 'react';

import { FactionChip } from '@/components/FactionChip';
import type { RolePortraitImage } from '@/components/RolePortrait';
import type { BoardInfoSection } from '@/features/room/model/BoardInfoSection';
import { TESTIDS } from '@/testids';

/** Renders configured role counts and reports previews without revealing dealt identities. */
export function BoardInfoContent<Id extends string>({
  sections,
  getPortrait,
  onRolePress,
  footer,
}: {
  readonly sections: readonly BoardInfoSection<Id>[];
  readonly getPortrait?: (roleId: string) => RolePortraitImage;
  /** Every role row opens a preview: a role the player cannot inspect is a bug. */
  readonly onRolePress: (roleId: Id) => void;
  /** Game-specific actions under the roles (e.g. werewolf board nominations). */
  readonly footer: ReactNode;
}) {
  return (
    <div className="board-info-content">
      {sections.map(
        (section) =>
          section.items.length > 0 && (
            <div
              key={section.kind === 'role' ? section.items[0].roleId : section.title}
              className="board-info-category"
              data-faction={section.tone}
            >
              {section.kind !== 'role' && (
                <span className="board-info-category-label">{section.title}</span>
              )}
              <div className="board-info-chips">
                {section.items.map((item) => {
                  const label =
                    item.count > 1 ? `${item.displayName}×${item.count}` : item.displayName;
                  return (
                    <FactionChip
                      key={item.roleId}
                      label={label}
                      tone={section.tone}
                      size="md"
                      onPress={() => onRolePress(item.roleId)}
                      fill="brush"
                      showChevron
                      portrait={getPortrait?.(item.roleId)}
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
