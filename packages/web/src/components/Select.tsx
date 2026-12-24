import './TextField.css';
import './Select.css';

import { type ComponentType, type Ref, type SVGProps, useId, useRef, useState } from 'react';

import { GameCover } from '@/components/GameCover';
import { InkIcon } from '@/components/InkIcon';
import { OptionList } from '@/components/OptionList';
import { PickerSheet } from '@/components/PickerSheet';
import { Pressable } from '@/components/Pressable';
import { TESTIDS } from '@/testids';

/** One value a `Select` offers, the label it is shown by and an optional leading picture. */
export interface SelectOption<V extends string> {
  readonly value: V;
  readonly label: string;
  /** A leading 40px tile before the label in the sheet (a game's cover). Decorative. */
  readonly media?: OptionMedia;
}

/**
 * The tile draws `src`; with no `src`, or when it fails to load, it draws `Icon` on `fill` (as the
 * game picker does).
 */
export interface OptionMedia {
  readonly src?: string;
  readonly Icon: ComponentType<SVGProps<SVGSVGElement>>;
  readonly fill: string;
}

/** A field that always holds one of its options. */
interface SelectFilled<V extends string> {
  readonly value: V;
  readonly placeholder?: never;
}

/**
 * A field that starts empty: the trigger shows `placeholder` until a value is picked; no row is
 * selected.
 */
interface SelectEmptyable<V extends string> {
  readonly value: V | null;
  readonly placeholder: string;
}

type SelectFieldProps<V extends string> = (SelectFilled<V> | SelectEmptyable<V>) & {
  readonly options: readonly SelectOption<V>[];
  readonly onChange: (value: V) => void;
  /** Names the field in a fail-fast error and in the log. */
  readonly name: string;
  readonly disabled?: boolean;
  readonly 'data-testid'?: string;
};

/** The option a picked value names; the field only ever offers `options`. */
function optionOf<V extends string>(
  options: readonly SelectOption<V>[],
  value: string,
  name: string,
): SelectOption<V> {
  const option = options.find((candidate) => candidate.value === value);
  if (option === undefined) {
    throw new Error(`[FAIL-FAST] Select「${name}」offers no option ${value}`);
  }
  return option;
}

/** What the trigger shows: the picked option's label, or an empty field's placeholder. */
function shownOf<V extends string>(
  field: SelectFilled<V> | SelectEmptyable<V>,
  options: readonly SelectOption<V>[],
  name: string,
): { readonly label: string; readonly isPlaceholder: boolean } {
  // The placeholder tells the two kinds apart (a generic value's type cannot).
  if (field.placeholder === undefined) {
    return { label: optionOf(options, field.value, name).label, isPlaceholder: false };
  }
  return field.value === null
    ? { label: field.placeholder, isPlaceholder: true }
    : { label: optionOf(options, field.value, name).label, isPlaceholder: false };
}

/**
 * The field's key: the picked value (or the placeholder) in the field skin and a chevron. It opens
 * the sheet; its name is the field's label followed by the value.
 */
function SelectTrigger({
  ref,
  id,
  labelledBy,
  valueId,
  text,
  cover,
  isPlaceholder,
  sizers,
  expanded,
  disabled,
  testId,
  onPress,
}: {
  readonly ref: Ref<HTMLButtonElement>;
  readonly id: string | undefined;
  readonly labelledBy: string;
  readonly valueId: string;
  readonly text: string;
  readonly cover?: OptionMedia;
  readonly isPlaceholder: boolean;
  /**
   * `null`: the trigger fills its container. Otherwise it is fitted: every option's label is laid
   * out unseen in the shown value's grid cell, so the trigger is as wide as its widest label, as
   * drawn in its own font, whichever is picked.
   */
  readonly sizers: readonly string[] | null;
  readonly expanded: boolean;
  readonly disabled: boolean | undefined;
  readonly testId: string | undefined;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      ref={ref}
      id={id}
      pressFeedback="face"
      fullWidth={sizers === null}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      aria-labelledby={labelledBy}
      data-testid={testId}
      onClick={onPress}
    >
      <span
        data-cover={cover !== undefined || undefined}
        className={
          sizers === null ? 'text-field select-trigger' : 'text-field select-trigger select-fitted'
        }
      >
        {cover && <GameCover className="select-cover" media={cover} />}
        <span className="select-trigger-values">
          <span
            id={valueId}
            className="select-trigger-value"
            data-placeholder={isPlaceholder || undefined}
            data-testid={testId === undefined ? undefined : TESTIDS.selectValue(testId)}
          >
            {text}
          </span>
          {sizers?.map((label, index) => (
            // Labels may repeat; the list is fixed while shown, so the index is their identity.
            <span key={index} className="select-trigger-value select-trigger-sizer">
              {label}
            </span>
          ))}
        </span>
        <InkIcon
          name="down"
          className="select-trigger-icon"
          testId={testId === undefined ? undefined : TESTIDS.selectChevron(testId)}
        />
      </span>
    </Pressable>
  );
}

/**
 * The one choice drop-down (docs/DESIGN.md「Choosing among values」): a trigger showing the picked
 * value that opens a pick sheet (`PickerSheet`) listing every option in one grouped card
 * (`OptionList`). Picking a row picks it and closes the sheet; the picked row only closes it.
 * Focus moves into the list on opening (its picked row centred and announced) and back to the
 * trigger on closing.
 */
function SelectField<V extends string>(
  props: SelectFieldProps<V> & {
    readonly width: 'fitted' | 'fill';
    readonly cover?: OptionMedia;
    readonly id?: string;
    /** The element naming the field: the caller's visible label, or OptionSelect's hidden one. */
    readonly labelId: string;
    readonly title: string;
  },
) {
  const { options, name, title } = props;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const valueId = useId();
  // Checked on render, not on opening: an empty field is a caller error whatever its width.
  if (options.length === 0) throw new Error(`[FAIL-FAST] Select「${name}」offers no option`);
  const shown = shownOf(props, options, name);
  const testId = props['data-testid'];
  return (
    <>
      <SelectTrigger
        ref={triggerRef}
        id={props.id}
        labelledBy={`${props.labelId} ${valueId}`}
        valueId={valueId}
        text={shown.label}
        cover={props.cover}
        isPlaceholder={shown.isPlaceholder}
        expanded={open}
        disabled={props.disabled}
        sizers={props.width === 'fitted' ? options.map((option) => option.label) : null}
        testId={testId}
        onPress={() => setOpen(true)}
      />
      <PickerSheet
        open={open}
        title={title}
        header={{ description: null, closeLabel: `关闭${title}` }}
        onClose={() => setOpen(false)}
        initialFocus={() => listRef.current}
        finalFocus={() => triggerRef.current}
        testId={testId === undefined ? undefined : TESTIDS.selectSheet(testId)}
      >
        <OptionList
          look="grouped"
          listRef={listRef}
          label={title}
          name={name}
          options={options}
          value={props.value}
          testId={testId}
          onPick={(value) => {
            setOpen(false);
            props.onChange(optionOf(options, value, name).value);
          }}
          onKeep={() => setOpen(false)}
        />
      </PickerSheet>
    </>
  );
}

/**
 * A drop-down whose caller renders its visible `<label htmlFor={id} id={labelId}>` (a form row):
 * it fills its container. `title` heads the sheet (「选择 X」).
 */
export function Select<V extends string>(
  props: SelectFieldProps<V> & {
    readonly id: string;
    readonly labelId: string;
    readonly title: string;
  },
) {
  return <SelectField {...props} width="fill" />;
}

/** The props `OptionSelect` and `LabeledSelect` share: a field that always holds a value. */
interface FittedSelectProps<V extends string> {
  readonly options: readonly SelectOption<V>[];
  readonly value: V;
  readonly onChange: (value: V) => void;
  /** Names the field in a fail-fast error and in the log. */
  readonly name: string;
  readonly 'data-testid'?: string;
}

/**
 * A drop-down at the end of a row whose title already says what it picks (a card heading such as
 * 战绩): named by `label` for assistive technology only, which also heads the sheet. It keeps one
 * width, its longest label, so picking never moves the row.
 */
export function OptionSelect<V extends string>({
  label,
  cover,
  ...props
}: FittedSelectProps<V> & { readonly label: string; readonly cover?: OptionMedia }) {
  const labelId = useId();
  return (
    <>
      <span id={labelId} className="visually-hidden">
        {label}
      </span>
      <SelectField
        {...props}
        width={cover ? 'fill' : 'fitted'}
        cover={cover}
        labelId={labelId}
        title={label}
      />
    </>
  );
}

/** A `LabeledSelect`'s props: the drop-down's and the visible label naming it. */
export type LabeledSelectProps<V extends string> = FittedSelectProps<V> & {
  readonly label: string;
  /** For section filters, group the label and picker opposite the section name. */
  readonly section?: string;
};

/**
 * A row of its own: the visible `label` at the start, the drop-down it names at the end (one
 * width, its longest label). Picks a filter or which item the content under it shows (a rarity,
 * a faction, the identity being edited); the sheet is headed 「选择{label}」.
 */
export function LabeledSelect<V extends string>({
  label,
  section,
  ...props
}: LabeledSelectProps<V>) {
  const labelId = useId();
  return (
    <div className="select-row" data-section={section !== undefined || undefined}>
      {section !== undefined && <span className="select-row-section">{section}</span>}
      <span id={labelId} className="select-row-label">
        {label}
      </span>
      <SelectField {...props} width="fitted" labelId={labelId} title={`选择${label}`} />
    </div>
  );
}
