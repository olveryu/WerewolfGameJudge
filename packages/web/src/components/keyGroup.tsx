/**
 * Key groups: the owner of in-flight state for a set of submit keys (keyPress.ts), and the context
 * every submit key reads it from (docs/DESIGN.md「按键」).
 *
 * A group's flight is its own state, set when a press starts work and cleared when the work
 * settles. It is deliberately not a React Action (`startTransition` / `useOptimistic`): React
 * batches every ongoing Transition together (react.dev useTransition, Caveats), so one group's
 * long work (an assistant answer) would keep every other group busy, and delay any other
 * Transition, until it ends. Which groups exist: each page's `useKeyGroup` (its own requests), the
 * room's command submission (`useRoomCommandSubmission`, every room command, including ones no key
 * started), and admin `CursorPager` (a query transition), which projects through the same look
 * table.
 *
 * Submit keys read their group from `KeyGroupProvider` (`useSubmitKey`, used by every key
 * component's `submit` prop), the way `useFormStatus` reads its form: nothing hands a key an
 * in-flight flag, so a submit key cannot miss its group. Pressing a key while its group runs is
 * unreachable from the page (busy keys swallow presses, held keys are disabled); a press that gets
 * there bypassed the key components, and fails fast here.
 */
import {
  createContext,
  type FormEvent,
  type MouseEvent,
  type ReactNode,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  busyKeyAttributes,
  type KeyGroupFlight,
  KeyLook,
  keyLookOf,
  type KeySpec,
  type SubmitKey,
} from '@/components/keyPress';
import { log } from '@/utils/logger';

const keyGroupLog = log.extend('KeyGroup');

/** The work a group runs: the key that started it (null: no key, e.g. a stage task) and its label. */
export interface KeyGroupRun {
  readonly key: string | null;
  readonly label: string;
}

/** A group of submit keys whose work excludes each other. */
export interface KeyGroup {
  /** Names the group in logs, e.g. 「反馈」, 「房间」. */
  readonly scope: string;
  readonly flight: KeyGroupFlight;
  /** The work running now, read at press time (a render's `flight` lags a press by one commit). */
  readonly running: () => KeyGroupRun | null;
  /** Holds the group while a pressed key's started work runs (`work` logs it and never rejects). */
  readonly start: (submit: SubmitKey, work: Promise<void>) => void;
}

const KeyGroupContext = createContext<KeyGroup | null>(null);

/** Puts `group` above the submit keys (and draft fieldsets) that belong to it. */
export function KeyGroupProvider({
  group,
  children,
}: {
  readonly group: KeyGroup;
  readonly children: ReactNode;
}) {
  return <KeyGroupContext value={group}>{children}</KeyGroupContext>;
}

/** The group of the nearest `KeyGroupProvider`; `user` names the reader in the failure. */
export function useKeyGroupContext(user: string): KeyGroup {
  const group = use(KeyGroupContext);
  if (group === null) {
    keyGroupLog.error('rendered outside a key group', { user });
    throw new Error(`[FAIL-FAST] ${user} rendered outside a KeyGroupProvider`);
  }
  return group;
}

/**
 * Starts a submit key's work and logs it: start, then settle with its duration or failure. The
 * work presents its own failure, so a rejection is logged and swallowed (the group frees and the
 * press can be retried). A press that throws before it returns its promise is a bug: it is logged
 * and rethrown to the press, and the group never enters flight.
 */
function startLogged(scope: string, submit: SubmitKey): Promise<void> {
  const { key, label } = submit;
  const startedAt = performance.now();
  keyGroupLog.debug('submit key started', { scope, key, label });
  let work: Promise<unknown>;
  try {
    work = submit.action();
  } catch (error: unknown) {
    keyGroupLog.error('submit key threw before starting its work', { scope, key, label, error });
    throw error;
  }
  return work.then(
    () => {
      keyGroupLog.info('submit key settled', {
        scope,
        key,
        label,
        durationMs: Math.round(performance.now() - startedAt),
      });
    },
    (error: unknown) => {
      keyGroupLog.warn('submit key rejected; the group is free again', {
        scope,
        key,
        label,
        durationMs: Math.round(performance.now() - startedAt),
        error,
      });
    },
  );
}

/**
 * Presses `submit` in `group`: the one entry to a submit key's work. Key components press through
 * it (`useSubmitKey`); a gesture surface that is not a key (the room title's long press) calls it
 * directly, after reading `group.running()`.
 */
export function pressSubmitKey(group: KeyGroup, submit: SubmitKey): void {
  const running = group.running();
  if (running !== null || group.flight.inFlight) {
    keyGroupLog.error('submit key pressed while its group is in flight', {
      scope: group.scope,
      key: submit.key,
      label: submit.label,
      running,
      pendingKey: group.flight.pendingKey,
    });
    throw new Error(
      `[FAIL-FAST] ${group.scope}: key "${submit.label}" pressed while ` +
        `"${running?.label ?? group.flight.pendingKey ?? 'outside work'}" is in flight`,
    );
  }
  group.start(submit, startLogged(group.scope, submit));
}

/**
 * Binds a form's submission to submit key `submit` in `group`: `onSubmit` goes on the `<form>` (it
 * runs after the browser's own field validation); the form's `type="submit"` key carries `submit`,
 * reads its look from the group and swallows the click an Enter dispatches while it runs. The one
 * form binding: a page's own group (`useKeyGroup` `form`) and the room's (a room task's answer
 * row) both use it.
 */
export function formSubmission(
  group: KeyGroup,
  submit: SubmitKey,
): { readonly onSubmit: (event: FormEvent) => void } {
  return {
    onSubmit: (event) => {
      event.preventDefault();
      pressSubmitKey(group, submit);
    },
  };
}

/** What a key component draws for its `submit` key, and what its press does. */
export interface SubmitKeyPress {
  readonly look: KeyLook;
  /** Undefined for a form's submit key: the form's own submission is its press. */
  readonly onClick: (() => void) | undefined;
}

/**
 * What submit key `submit` draws and does in `group`: its look from the table, and a press that
 * asks first (`ask`) when it declares a question. `viaForm`: the key is a form's `type="submit"`
 * key, whose press is the form's submission (`useKeyGroup` `form`).
 */
export function resolveSubmitKey(
  group: KeyGroup,
  submit: SubmitKey,
  options: { readonly viaForm: boolean } = { viaForm: false },
): SubmitKeyPress {
  const run = () => pressSubmitKey(group, submit);
  const { ask } = submit;
  return {
    look: keyLookOf(group.flight, submit.key),
    onClick: options.viaForm ? undefined : ask === undefined ? run : () => ask(run),
  };
}

/** A key component's submit key, read from its group's context (`resolveSubmitKey`). */
export function useSubmitKey(
  submit: SubmitKey | undefined,
  options: { readonly viaForm: boolean } = { viaForm: false },
): SubmitKeyPress | null {
  const group = use(KeyGroupContext);
  if (submit === undefined) return null;
  if (group === null) {
    keyGroupLog.error('submit key rendered outside a key group', {
      key: submit.key,
      label: submit.label,
    });
    throw new Error(`[FAIL-FAST] submit key "${submit.label}" rendered outside a KeyGroupProvider`);
  }
  return resolveSubmitKey(group, submit, options);
}

/**
 * The flight a group's owner keeps: the run that started the work, set at the press and cleared
 * when the work settles. `heldBy` is outside work the group waits for (a page's own read of what a
 * refresh key re-reads).
 */
export function useKeyGroupOwner(heldBy: boolean): {
  readonly flight: KeyGroupFlight;
  readonly running: () => KeyGroupRun | null;
  /** Holds the group with `entry` until `work` settles; `work` never rejects. */
  readonly run: (entry: KeyGroupRun, work: Promise<void>) => void;
} {
  const [pending, setPending] = useState<KeyGroupRun | null>(null);
  // The group's own single-flight truth between a press and the commit that shows it.
  const runningRef = useRef<KeyGroupRun | null>(null);
  const inFlight = pending !== null || heldBy;
  const pendingKey = pending?.key ?? null;
  const flight = useMemo(() => ({ inFlight, pendingKey }), [inFlight, pendingKey]);
  const running = useCallback(() => runningRef.current, []);
  const run = useCallback((entry: KeyGroupRun, work: Promise<void>) => {
    runningRef.current = entry;
    setPending(entry);
    void work.finally(() => {
      runningRef.current = null;
      setPending(null);
    });
  }, []);
  return { flight, running, run };
}

/**
 * A key that edits the draft `group`'s work submits (清空, 重置, 选板子, a question's 取消) and sits
 * outside the draft's `DraftFieldset`: an open key, frozen with the draft's fields while the
 * group's work runs. The one freeze for such keys: a page group's `draft` and `useDraftKey` (a key
 * under a group it does not own, e.g. the room action zone's question) both return it.
 */
export function draftKey(flight: KeyGroupFlight, onClick: () => void): KeySpec {
  return { onClick, disabled: flight.inFlight };
}

/** `draftKey` under the enclosing group (`KeyGroupProvider`); fails fast outside one. */
export function useDraftKey(user: string, onClick: () => void): KeySpec {
  return draftKey(useKeyGroupContext(user).flight, onClick);
}

/** A page's own key group, with its form binding. */
export interface PageKeyGroup extends KeyGroup {
  /** Binds a form's submission to submit key `submit` in this group (`formSubmission`). */
  readonly form: (submit: SubmitKey) => { readonly onSubmit: (event: FormEvent) => void };
  /** A key that edits the draft the group's work submits (`draftKey`). */
  readonly draft: (onClick: () => void) => KeySpec;
}

/**
 * The owner of a screen's own async presses (the room's commands are owned by the room
 * submission instead). `scope` names the group in logs, e.g. 「反馈」. Render the keys under
 * `<KeyGroupProvider group={keys}>`.
 */
export function useKeyGroup(
  scope: string,
  options: { readonly heldBy: boolean } = { heldBy: false },
): PageKeyGroup {
  const owner = useKeyGroupOwner(options.heldBy);
  const group: KeyGroup = {
    scope,
    flight: owner.flight,
    running: owner.running,
    start: (submit, work) => owner.run({ key: submit.key, label: submit.label }, work),
  };
  return {
    ...group,
    form: (submit) => formSubmission(group, submit),
    draft: (onClick) => draftKey(owner.flight, onClick),
  };
}

/**
 * A key component's press: an open key (`onClick`, always pressable), or a submit key (`submit`,
 * read from its group). `look` is for a renderer that routes a submit key's press itself (the room
 * action zone asks a key's confirmation in place): it reads the look with `useSubmitKey` and hands
 * it over with its own `onClick`.
 */
export type KeyPressProps<TClick> =
  | { readonly submit: SubmitKey; readonly onClick?: never; readonly look?: never }
  | { readonly submit?: never; readonly onClick?: TClick; readonly look?: KeyLook };

/**
 * What a key component puts on its native `<button>` for its press: the group's look (busy:
 * focusable, `aria-busy` + `aria-disabled`, presses swallowed; held: natively disabled) over its
 * own business `disabled`. The one implementation every key component calls.
 */
export function useKeyPressAttributes<TEvent extends MouseEvent<HTMLButtonElement>>(input: {
  readonly submit: SubmitKey | undefined;
  readonly look: KeyLook | undefined;
  readonly onClick: ((event: TEvent) => void) | undefined;
  readonly viaForm: boolean;
  readonly disabled: boolean | undefined;
  readonly ariaBusy: boolean | 'true' | 'false' | undefined;
  readonly ariaDisabled: boolean | 'true' | 'false' | undefined;
}) {
  const submitPress = useSubmitKey(input.submit, { viaForm: input.viaForm });
  const look = submitPress?.look ?? input.look ?? KeyLook.idle;
  const busy = busyKeyAttributes<TEvent>({
    busy: look.busy,
    onClick: submitPress === null ? input.onClick : submitPress.onClick,
    ariaBusy: input.ariaBusy,
    ariaDisabled: input.ariaDisabled,
  });
  return { ...busy, disabled: input.disabled === true || look.held || undefined };
}
