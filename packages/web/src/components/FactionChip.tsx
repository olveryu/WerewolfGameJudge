import './FactionChip.css';

import { Badge, type BadgeTone } from './Badge';
import { Pressable } from './Pressable';
import { RolePortrait, type RolePortraitImage } from './RolePortrait';

/** A role name (optionally with ×count) as a badge in its group's tone; a button when it has an action. */
export function FactionChip({
  label,
  tone,
  size = 'sm',
  fill,
  onPress,
  showChevron = false,
  portrait,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly tone: BadgeTone;
  readonly size?: 'sm' | 'md';
  readonly fill?: 'paper' | 'slip' | 'brush';
  readonly onPress?: () => void;
  readonly showChevron?: boolean;
  readonly portrait?: RolePortraitImage;
  readonly 'data-testid'?: string;
}) {
  if (fill === 'brush' && onPress && showChevron) {
    return (
      <Pressable onClick={onPress} data-testid={testId}>
        <span className="faction-role">
          {portrait && <RolePortrait image={portrait} size="lg" />}
          <span className="faction-brush" data-faction={tone}>
            {label}
            <svg aria-hidden="true" viewBox="0 0 9 14" fill="currentColor">
              <path d="M1 1Q2 0 3 1L8 6Q9 7 7 8L1 13Q0 12 1 11L5 7Z" />
            </svg>
          </span>
        </span>
      </Pressable>
    );
  }
  return (
    <Badge
      tone={tone}
      size={size}
      fill={fill}
      onPress={onPress}
      showChevron={showChevron}
      data-testid={testId}
    >
      {label}
    </Badge>
  );
}
