import { Badge, type BadgeTone } from './Badge';

/** A role name (optionally with ×count) as a badge in its group's tone; a button when it has an action. */
export function FactionChip({
  label,
  tone,
  size = 'sm',
  fill,
  onPress,
  showChevron = false,
  'data-testid': testId,
}: {
  readonly label: string;
  readonly tone: BadgeTone;
  readonly size?: 'sm' | 'md';
  readonly fill?: 'paper' | 'slip' | 'brush';
  readonly onPress?: () => void;
  readonly showChevron?: boolean;
  readonly 'data-testid'?: string;
}) {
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
