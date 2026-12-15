/**
 * Key groups: the owner of in-flight state for a set of submit keys (keyPress.ts), and the context
 * every submit key reads it from (docs/DESIGN.md「按键」).
 *
 * A group's flight is its own state, set when a press starts work and cleared when the work
 * settles. It is deliberately not a React Action (`startTransition` / `useOptimistic`): React
 * batches every ongoing Transition together (react.dev useTransition, Caveats), so one group's
 * long work (an assistant answer) would keep every other group busy, and delay any other
 * Transition, until it ends. Which groups exist: each page's `useKeyGroup` (its own requests), the
 * room's command submission (`useRoomCommandSubmission`: the room commands sent through it, by a
 * key or by stage work, and a key's multi-step submission (`submitSequence`); the room commands
 * sent around it, by a key or by a stage effect, are registered in docs/DESIGN.md「按键」), and
 * admin `CursorPager` (a query transition), which projects
 * through the same look table.
 *
 * Submit keys read their group from `KeyGroupProvider` (`useSubmitKey`, used by every key
 * component's `submit` prop), the way `useFormStatus` reads its form: no layer hands a key an
 * in-flight flag, and a key component given `submit` rendered outside a provider fails fast. Busy
 * keys swallow presses and held keys are natively disabled, so a press that reaches a group in
 * flight bypassed the key components; it fails fast here (keyGroup.test).
 *
 * A group's flight stays with its owner: `KeyGroup` carries no flight, only what is derived from it
 * here — a submit key's look (`lookOf`, the one table) and whether the work holds a draft or a
 * dialog's way out (`holds`). Outside this module the group's work is read by the key components,
 * `DraftFieldset`, `DecisionDialog`'s `heldBy`, the panels' `unsavedChanges.isSubmitting` (the
 * owner's `holds`), and the readers registered in docs/DESIGN.md 「按键」 (each with its reason).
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
  type SubmitKey,
} from '@/components/keyPress';
import { log } from '@/utils/logger';

const keyGroupLog = log.extend('KeyGroup');

/** The work a group runs: the key that started it (null: no key, e.g. a stage task) and its label. */
export interface KeyGroupRun {
  readonly key: string | null;
  readonly label: string;
}

/**
 * Which of a group's work holds a draft or a dialog's way out: any of it, or only the work of the
 * named submit keys (the draft they submit).
 */
export type GroupHold = 'any' | readonly string[];

/** A group of submit keys whose work excludes each other. */
export interface KeyGroup {
  /** Names the group in logs, e.g. 「反馈」, 「房间」. */
  readonly scope: string;
  /** The work running now, read at press time (a render lags a press by one commit). */
  readonly running: () => KeyGroupRun | null;
  /** Holds the group while a pressed key's started work runs (`work` logs it and never rejects). */
  readonly start: (submit: SubmitKey, work: Promise<void>) => void;
  /** How submit key `key` draws now: the one look table (keyPress.ts). */
  readonly lookOf: (key: string) => KeyLook;
  /** Whether the group's work holds `hold` now. */
  readonly holds: (hold: GroupHold) => boolean;
}

/**
 * The one construction of a `KeyGroup` from its owner's flight: every owner (a page's
 * `useKeyGroup`, the room's command submission) and the tests' frozen groups build through it, so
 * `lookOf` and `holds` mean the same in every group.
 */
export function keyGroupOf(input: {
  readonly scope: string;
  readonly flight: KeyGroupFlight;
  readonly running: KeyGroup['running'];
  readonly start: KeyGroup['start'];
}): KeyGroup {
  const { flight } = input;
  return {
    scope: input.scope,
    running: input.running,
    start: input.start,
    lookOf: (key) => keyLookOf(flight, key),
    holds: (hold) =>
      hold === 'any'
        ? flight.inFlight
        : flight.pendingKey !== null && hold.includes(flight.pendingKey),
  };
}

const KeyGroupContext = createContext<KeyGroup | null>(null);

/** Puts `group` above the submit keys, draft fieldsets and held dialogs that belong to it. */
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
  return requireGroup(use(KeyGroupContext), user);
}

function requireGroup(group: KeyGroup | null, user: string): KeyGroup {
  if (group === null) {
    keyGroupLog.error('rendered outside a key group', { user });
    throw new Error(`[FAIL-FAST] ${user} rendered outside a KeyGroupProvider`);
  }
  return group;
}

/**
 * Whether the enclosing group's work holds `hold` (`KeyGroup.holds`); `undefined`: nothing is
 * held, and no group is read. `user` names the reader when it renders outside a group.
 */
export function useGroupHold(user: string, hold: GroupHold | undefined): boolean {
  if (hold === undefined) return false;
  return requireGroup(use(KeyGroupContext), user).holds(hold);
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
    keyGroupLog.error('submit key threw before starting its work', { scope, key, label }, error);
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
      keyGroupLog.warn(
        'submit key rejected; the group is free again',
        { scope, key, label, durationMs: Math.round(performance.now() - startedAt) },
        error,
      );
    },
  );
}

/**
 * Presses `submit` in `group`: the one entry to a submit key's work. Key components press through
 * it (`useSubmitKey`); a surface that is not a key calls it directly: the room title's long press
 * (after reading `group.running()`), the WeChat entry's automatic attempt in its mount effect
 * (`WechatLoginEntry`, once per launch by `beginAutomaticWechatLoginAttempt`), and the decrypto
 * encryptor select, which submits on change and sits in a `DraftFieldset` that freezes it while
 * the room group runs (`DecryptoTeamSetup`).
 */
export function pressSubmitKey(group: KeyGroup, submit: SubmitKey): void {
  const running = group.running();
  if (running !== null || group.holds('any')) {
    keyGroupLog.error('submit key pressed while its group is in flight', {
      scope: group.scope,
      key: submit.key,
      label: submit.label,
      runningKey: running?.key,
      runningLabel: running?.label,
    });
    throw new Error(
      `[FAIL-FAST] ${group.scope}: key "${submit.label}" pressed while ` +
        `"${running?.label ?? 'outside work'}" is in flight`,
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
    look: group.lookOf(submit.key),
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

/** A page's own key group, with its form binding. */
export interface PageKeyGroup extends KeyGroup {
  /** Binds a form's submission to submit key `submit` in this group (`formSubmission`). */
  readonly form: (submit: SubmitKey) => { readonly onSubmit: (event: FormEvent) => void };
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
  const group = keyGroupOf({
    scope,
    flight: owner.flight,
    running: owner.running,
    start: (submit, work) => owner.run({ key: submit.key, label: submit.label }, work),
  });
  return { ...group, form: (submit) => formSubmission(group, submit) };
}

/**
 * A key component's press: an open key (`onClick`, always pressable), or a submit key (`submit`,
 * read from its group). `look` is for a renderer that routes a submit key's press itself (the room
 * action zone's armed confirmation, the identity card's 「知道了」 unlocked by its entrance): it
 * reads the submit key with `useSubmitKey` and hands over that look with its own `onClick`. The
 * type does not stop a caller from passing another look; the look table stays the only source of
 * busy and held because every such renderer passes `useSubmitKey`'s (lint and review, not types).
 */
export type KeyPressProps<TClick> =
  | { readonly submit: SubmitKey; readonly onClick?: never; readonly look?: never }
  | { readonly submit?: never; readonly onClick?: TClick; readonly look?: KeyLook };

/**
 * What a key component puts on its native `<button>` for its press: the group's look (busy:
 * focusable, `aria-busy` + `aria-disabled`, presses swallowed; held: natively disabled) over its
 * own business `disabled`. A busy key ignores its business `disabled` (its text emptied as the work
 * started), so it keeps focus until its work ends. The one implementation every key component
 * calls.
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
  return { ...busy, disabled: (input.disabled === true && !look.busy) || look.held || undefined };
}
