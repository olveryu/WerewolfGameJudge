import './OptionRow.css';

import type { ComponentType, ReactNode, SVGProps } from 'react';
import { NavLink } from 'react-router';

import IconCheckmark from '~icons/ion/checkmark';

interface OptionRowContent {
  readonly label: ReactNode;
  /** A leading icon (a page's icon in a navigation list). */
  readonly icon?: ComponentType<SVGProps<SVGSVGElement>>;
  readonly count?: ReactNode;
  /** The check on the chosen row (default); a navigation bar marks its page by the tint alone. */
  readonly showCheck?: boolean;
  readonly testId?: string;
}

/** A choice: `aria-pressed` carries it. */
interface OptionRowChoice extends OptionRowContent {
  readonly selected: boolean;
  readonly onPress: () => void;
}

/** A page: `aria-current="page"` marks the current one (NavLink matches the location). */
interface OptionRowLink extends OptionRowContent {
  readonly to: string;
  /** Match only the exact path (an index page). */
  readonly end?: boolean;
  readonly onNavigate?: () => void;
}

function OptionRowBody({
  label,
  icon,
  count,
  showCheck,
  selected,
}: OptionRowContent & { readonly selected: boolean }) {
  const Icon = icon;
  return (
    <>
      {Icon !== undefined && <Icon aria-hidden className="option-row-icon" />}
      <span className="option-row-label">{label}</span>
      {count !== undefined && (
        <span className="option-row-count">
          {/* Read as 「标签（数）」, not run into the label. */}
          <span className="visually-hidden">（</span>
          {count}
          <span className="visually-hidden">）</span>
        </span>
      )}
      {showCheck !== false && selected && <IconCheckmark aria-hidden />}
    </>
  );
}

/**
 * One row of a pick list (a filter value, a category) or of a page list (navigation): label,
 * optional icon and count, and a check on the chosen one. The state is `aria-pressed` for a choice
 * and `aria-current` for a page, so it never rests on color. Navigation replaces the history entry
 * (section switches, not new pages).
 */
export function OptionRow(props: OptionRowChoice | OptionRowLink) {
  if ('to' in props) {
    return (
      <NavLink
        to={props.to}
        replace
        end={props.end}
        className="option-row"
        data-press
        data-testid={props.testId}
        onClick={props.onNavigate}
      >
        {({ isActive }) => <OptionRowBody {...props} selected={isActive} />}
      </NavLink>
    );
  }
  return (
    <button
      type="button"
      className="option-row"
      data-press
      aria-pressed={props.selected}
      data-testid={props.testId}
      onClick={props.onPress}
    >
      <OptionRowBody {...props} />
    </button>
  );
}
