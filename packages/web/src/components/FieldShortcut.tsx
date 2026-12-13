import './FieldShortcut.css';

import { type ReactNode, type SyntheticEvent, useState } from 'react';

/**
 * A pointer shortcut that moves focus to another text field without dropping the keyboard: a
 * label bound to the field, whose press never takes focus, so focus goes straight from the field
 * being typed in to the target field. Not a key and not focusable; keyboard and screen reader
 * users reach the target field itself.
 */
export function FieldShortcut({
  htmlFor,
  children,
}: {
  readonly htmlFor: string;
  readonly children: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  // Cancelling pointerdown also cancels the compatibility mousedown's default (focus), per the
  // Pointer Events spec, so one handler keeps the field being typed in focused.
  const keepFocus = (event: SyntheticEvent) => event.preventDefault();
  // The press shows through a state attribute press.css reads (`[data-press='opacity'][data-pressed]`),
  // not `:active`: engines differ on whether `:active` applies once the pointerdown default is cancelled.
  return (
    <label
      className="field-shortcut"
      htmlFor={htmlFor}
      data-press="opacity"
      data-pressed={pressed || undefined}
      onPointerDown={(event) => {
        keepFocus(event);
        setPressed(true);
      }}
      onPointerUp={() => setPressed(false)}
      onPointerCancel={() => setPressed(false)}
      onPointerLeave={() => setPressed(false)}
    >
      {children}
    </label>
  );
}
