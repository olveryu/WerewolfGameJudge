/** Shared play state for the action comparison, so every variant runs the same step the same way. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import { confirmAction, confirmView } from '@/features/room/confirm';
import { alertStore } from '@/utils/alert';
import { showDismissAlert } from '@/utils/alertPresets';

import {
  describeAction,
  findPickSeatAction,
  type LabAction,
  type LabNotice,
  type LabPickSeatAction,
  type LabScenario,
  type LabViewAction,
} from './scenarios';

export type LabOutcome =
  | { readonly kind: 'acting' }
  | { readonly kind: 'result'; readonly notice: LabNotice; readonly summary: string }
  | { readonly kind: 'done'; readonly summary: string };

export interface LabSession {
  readonly scenario: LabScenario;
  /** The seat-picking action whose targets the seats currently offer. */
  readonly armed: LabPickSeatAction | null;
  readonly selectedSeat: number | null;
  readonly outcome: LabOutcome;
  readonly arm: (action: LabPickSeatAction | null) => void;
  readonly selectSeat: (seat: number | null) => void;
  readonly submit: (action: LabAction, seat: number | null) => void;
  readonly acknowledge: () => void;
}

export function useLabSession(scenario: LabScenario): LabSession {
  const [armed, setArmed] = useState<LabPickSeatAction | null>(null);
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [outcome, setOutcome] = useState<LabOutcome>({ kind: 'acting' });
  const arm = useCallback((action: LabPickSeatAction | null) => {
    setArmed(action);
    setSelectedSeat(null);
  }, []);
  const submit = useCallback(
    (action: LabAction, seat: number | null) => {
      const summary = describeAction(action, seat);
      const notice = scenario.describeResult(action, seat);
      setArmed(null);
      setSelectedSeat(null);
      setOutcome(notice === null ? { kind: 'done', summary } : { kind: 'result', notice, summary });
    },
    [scenario],
  );
  const acknowledge = useCallback(() => {
    setOutcome((current) =>
      current.kind === 'result' ? { kind: 'done', summary: current.summary } : current,
    );
  }, []);
  return {
    scenario,
    armed,
    selectedSeat,
    outcome,
    arm,
    selectSeat: setSelectedSeat,
    submit,
    acknowledge,
  };
}

/** The seat-picking action a variant offers without asking the player to pick the action first. */
export function resolveAutoArmedAction(session: LabSession): LabPickSeatAction | null {
  return session.outcome.kind === 'acting' ? findPickSeatAction(session.scenario) : null;
}

/** Dialog confirmation of a picked seat, as the shared step interaction asks today. */
export function confirmSeatInDialog(
  session: LabSession,
  action: LabPickSeatAction,
  seat: number,
): void {
  session.selectSeat(seat);
  confirmAction({
    label: describeAction(action, seat),
    onCancel: () => session.selectSeat(null),
    onConfirm: () => session.submit(action, seat),
  });
}

/** Dialog flow of an action without a target: confirm, or ask before showing information. */
export function pressActionInDialog(
  session: LabSession,
  action: Exclude<LabAction, LabPickSeatAction>,
): void {
  if (action.kind === 'direct') {
    confirmAction({ label: action.label, onConfirm: () => session.submit(action, null) });
    return;
  }
  confirmView({
    label: action.label,
    onView: () =>
      showDismissAlert(action.content.title, action.content.text, () =>
        session.submit(action, null),
      ),
  });
}

/** Shows a step's private result in a dialog once no other dialog is open. */
export function useResultDialog(session: LabSession): void {
  const alert = useSyncExternalStore(alertStore.subscribe, alertStore.getSnapshot);
  const shownNotice = useRef<LabNotice | null>(null);
  const { outcome, acknowledge } = session;
  useEffect(() => {
    if (outcome.kind !== 'result' || alert !== null || shownNotice.current === outcome.notice) {
      return;
    }
    shownNotice.current = outcome.notice;
    showDismissAlert(outcome.notice.title, outcome.notice.text, acknowledge);
  }, [acknowledge, alert, outcome]);
}

export type LabInlineFlow =
  | { readonly kind: 'idle' }
  | { readonly kind: 'target'; readonly action: LabPickSeatAction }
  | { readonly kind: 'confirm'; readonly action: LabAction; readonly seat: number | null }
  | { readonly kind: 'viewing'; readonly action: LabViewAction };

/** Confirmation and reveal kept on the page instead of in a dialog. */
export function useInlineFlow(session: LabSession) {
  const [flow, setFlow] = useState<LabInlineFlow>({ kind: 'idle' });
  const { submit, selectSeat } = session;
  const reset = useCallback(() => {
    selectSeat(null);
    setFlow({ kind: 'idle' });
  }, [selectSeat]);
  const confirm = useCallback(() => {
    if (flow.kind !== 'confirm') return;
    if (flow.action.kind === 'view') {
      setFlow({ kind: 'viewing', action: flow.action });
      return;
    }
    submit(flow.action, flow.seat);
    setFlow({ kind: 'idle' });
  }, [flow, submit]);
  const finishViewing = useCallback(() => {
    if (flow.kind !== 'viewing') return;
    submit(flow.action, null);
    setFlow({ kind: 'idle' });
  }, [flow, submit]);
  return {
    flow,
    reset,
    confirm,
    finishViewing,
    pickTarget: (action: LabPickSeatAction) => setFlow({ kind: 'target', action }),
    ask: (action: LabAction, seat: number | null) => {
      selectSeat(seat);
      setFlow({ kind: 'confirm', action, seat });
    },
  };
}

export type LabInlineFlowControls = ReturnType<typeof useInlineFlow>;

/** Taps on the phone's own controls and confirmation dialogs opened, counted from page load. */
export function useLabMeter(): { readonly taps: number; readonly dialogs: number } {
  const [taps, setTaps] = useState(0);
  const [dialogs, setDialogs] = useState(0);
  useEffect(() => {
    const countTap = (event: MouseEvent) => {
      const { target } = event;
      if (!(target instanceof Element)) return;
      if (target.closest('button') === null || target.closest('[data-lab-meter]') !== null) return;
      setTaps((count) => count + 1);
    };
    document.addEventListener('click', countTap, { capture: true });
    return () => document.removeEventListener('click', countTap, { capture: true });
  }, []);
  useEffect(() => {
    let previous = alertStore.getSnapshot();
    return alertStore.subscribe(() => {
      const next = alertStore.getSnapshot();
      if (next !== null && next !== previous) setDialogs((count) => count + 1);
      previous = next;
    });
  }, []);
  return { taps, dialogs };
}
