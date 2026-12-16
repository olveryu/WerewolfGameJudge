import './OptionRow.css';

import { type ComponentType, type ReactNode, type SVGProps, useState } from 'react';
import { NavLink } from 'react-router';

import { AppListbox, useListboxItemContext } from '@/components/AppListbox';
import type { OptionMedia, SelectOption } from '@/components/Select';
import { assetLog } from '@/utils/logger';
import IconCheckmark from '~icons/ion/checkmark';

const rowLog = assetLog.extend('OptionRow');

interface OptionRowContent {
  readonly label: ReactNode;
  /** A leading icon (a page's icon in a navigation list). */
  readonly icon?: ComponentType<SVGProps<SVGSVGElement>>;
  readonly count?: ReactNode;
  /** The check on the chosen row (default); a navigation bar marks its page by the tint alone. */
  readonly showCheck?: boolean;
  /** A leading picture before the icon and the label. */
  readonly media?: OptionMedia;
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

/** A listbox option of a pick sheet's list (`OptionList`): `aria-selected` carries the choice. */
interface OptionRowOptionProps extends OptionRowContent {
  readonly option: SelectOption<string>;
  /** The list's look (`OptionList`), drawn by this sheet's `[data-look]` rules. */
  readonly look: 'grouped';
}

function OptionRowMedia({ media }: { readonly media: OptionMedia }) {
  const [failed, setFailed] = useState(false);
  const { src, Icon, fill } = media;
  return (
    <span
      className="option-row-media"
      aria-hidden="true"
      style={{ '--option-row-media-fill': fill }}
    >
      {src === undefined || failed ? (
        <Icon aria-hidden />
      ) : (
        <img
          crossOrigin="anonymous"
          src={src}
          alt=""
          decoding="async"
          onError={() => {
            rowLog.warn('选择列表行图片加载失败', { src });
            setFailed(true);
          }}
        />
      )}
    </span>
  );
}

function OptionRowBody({
  label,
  icon,
  count,
  showCheck,
  media,
  selected,
}: OptionRowContent & { readonly selected: boolean }) {
  const Icon = icon;
  return (
    <>
      {media !== undefined && <OptionRowMedia media={media} />}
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
      {showCheck !== false && selected && (
        <IconCheckmark aria-hidden className="option-row-check" />
      )}
    </>
  );
}

/** The option's body, which reads its selection from the listbox item it is drawn in. */
function OptionRowOptionBody(props: OptionRowContent) {
  const { selected } = useListboxItemContext();
  return <OptionRowBody {...props} selected={selected} />;
}

/**
 * One row of a pick list (a filter value, a category), of a pick sheet's listbox (`OptionList`)
 * or of a page list (navigation): optional picture, icon and count, the label, and a check on the
 * chosen one. The state is `aria-pressed` for a choice, `aria-selected` for a listbox option and
 * `aria-current` for a page, so it never rests on color. Navigation replaces the history entry
 * (section switches, not new pages).
 */
export function OptionRow(props: OptionRowChoice | OptionRowLink | OptionRowOptionProps) {
  if ('option' in props) {
    const { option, look, ...content } = props;
    return (
      <AppListbox.Item
        item={option}
        className="option-row"
        data-look={look}
        data-press
        data-testid={props.testId}
      >
        <OptionRowOptionBody {...content} />
      </AppListbox.Item>
    );
  }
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
