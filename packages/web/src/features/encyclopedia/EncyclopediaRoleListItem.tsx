/** Encyclopedia role card: faction accent bar, list image, name and ability tag chips. */
import './Encyclopedia.css';

import { Pressable } from '@/components/Pressable';
import { RolePortrait } from '@/components/RolePortrait';
import { TESTIDS } from '@/testids';

import type { EncyclopediaRoleEntry } from './encyclopediaSource';

/** Role card button; opens the role detail. */
export function EncyclopediaRoleListItem({
  entry,
  onPress,
}: {
  readonly entry: EncyclopediaRoleEntry;
  readonly onPress: (roleId: string) => void;
}) {
  const tags = entry.tags ?? [];
  return (
    <Pressable
      pressFeedback="face"
      fullWidth
      data-testid={TESTIDS.encyclopediaRoleItem(entry.id)}
      onClick={() => onPress(entry.id)}
    >
      <span className="encyclopedia-role-card" data-color-key={entry.factionColorKey}>
        <span className="encyclopedia-role-accent" aria-hidden />
        {entry.listPortrait !== null && (
          <span className="encyclopedia-role-badge-slot">
            {/* The list is long; most cards start below the fold. */}
            <RolePortrait image={entry.listPortrait} size="md" loading="lazy" />
          </span>
        )}
        <span className="encyclopedia-role-name">{entry.displayName}</span>
        {tags.length > 0 && (
          <span className="encyclopedia-tag-row">
            {tags.map((tag) => (
              <span key={tag.key} className="encyclopedia-tag" data-color-key={tag.colorKey}>
                {tag.label}
              </span>
            ))}
          </span>
        )}
      </span>
    </Pressable>
  );
}
